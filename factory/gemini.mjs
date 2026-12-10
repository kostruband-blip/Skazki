// Клиент Gemini для фабрики: список моделей у API (кэш 6ч), кольцо модель×ключ,
// паузы по таблице ошибок, пауза ≥7с между запросами. Имена моделей в коде не хардкодятся.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import carousel from '../web/lib/carousel.js';
import modelsLib from '../web/lib/models.js';

const here = dirname(fileURLToPath(import.meta.url));
const CACHE = join(here, '.cache', 'models.json');
const API = 'https://generativelanguage.googleapis.com/v1beta/';
const MIN_GAP_MS = 7000;
const CACHE_TTL = 6 * 3600 * 1000;

export function keysFromEnv(env = process.env) {
  return ['GEMINI_API_KEY', 'GEMINI_KEY_2', 'GEMINI_KEY_3'].map((k) => env[k]).filter(Boolean);
}

// Таблица пауз из спецификации фабрики.
export function pauseFor(status, body, now = Date.now()) {
  const err = (body && body.error) || {};
  const text = JSON.stringify({ message: err.message, details: err.details, code: err.code });
  if (status === 429) {
    if (/limit["']?\s*[:=]\s*["']?0(?:\D|$)/i.test(text) || /quotaLimitValue["']?\s*:\s*0/.test(text)) {
      return { until: now + 24 * 3600 * 1000, reason: 'limit-zero-24h' };
    }
    if (/per.?day|daily/i.test(text)) {
      return { until: carousel.nextPacificMidnight(now), reason: 'per-day-pacific' };
    }
    const details = Array.isArray(err.details) ? err.details : [];
    const d = details.find((x) => x && x['@type'] === 'type.googleapis.com/google.rpc.RetryInfo');
    const m = typeof d?.retryDelay === 'string' ? d.retryDelay.match(/^(\d+(?:\.\d+)?)s$/) : null;
    return { until: now + (m ? Number(m[1]) * 1000 : 60 * 1000), reason: m ? 'minute-retrydelay' : 'minute-60s' };
  }
  if (status === 401 || status === 403) return { until: now + 24 * 3600 * 1000, reason: 'auth-24h' };
  if (status === 404) return { until: now + 6 * 3600 * 1000, reason: 'not-found-6h' };
  if (status >= 500) return { until: now + 2 * 60 * 1000, reason: 'server-2m' };
  if (status >= 400) return { until: now + 10 * 60 * 1000, reason: 'bad-request-10m' };
  return { until: now + 60 * 1000, reason: 'unknown-60s' };
}

export function cellId(model, key) {
  return `${model}::${key.slice(0, 4)}…${key.slice(-4)}`;
}

// Кольцо из всех комбинаций модель × ключ; не падает, если комбинаций меньше 10.
export function buildRing(models, keys) {
  const ring = [];
  for (const m of models) for (const k of keys) ring.push({ model: m, key: k, id: cellId(m, k) });
  return ring;
}

async function loadModels(key, deadline, env) {
  // 1) список моделей у API с кэшем 6 часов (свой файл — переживает рестарты CI)
  if (existsSync(CACHE)) {
    try {
      const c = JSON.parse(readFileSync(CACHE, 'utf8'));
      if (Date.now() - c.at < CACHE_TTL && Array.isArray(c.models) && c.models.length) return c.models;
    } catch { /* кэш битый — перезапрос */ }
  }
  // переиспользуем архитектуру web/lib/models.js (постраничный список + фолбэк)
  const st = await modelsLib.load(key, deadline);
  let list = modelsLib.rank(st.models, 'text');
  if (!list.length) {
    // после фильтрации пусто — любые generateContent, кроме image/tts/audio/embed
    const banned = /image|tts|audio|embed|veo|lyria|banana|live|video|aqa|robotics|computer|customtools/i;
    list = st.models.filter((m) =>
      Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent') &&
      !banned.test(String(m.name || '')));
  }
  const names = [...new Set(list.map((m) => String(m.name || '').replace(/^models\//, '')))];
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify({ at: Date.now(), models: names }, null, 2));
  return names;
}

function extractJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callModel(cell, prompt, opts) {
  const { fetchImpl, json, temperature, timeoutMs = 60000 } = opts;
  const config = json
    ? { responseMimeType: 'application/json', temperature, maxOutputTokens: 16384 }
    : { temperature, maxOutputTokens: 16384 };
  const res = await fetchImpl(`${API}models/${encodeURIComponent(cell.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cell.key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: config }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
}

function textOf(body) {
  const parts = body?.candidates?.[0]?.content?.parts || [];
  return parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
}

/**
 * Один запрос к кольцу. Ожидание ≥7с между ЛЮБЫМИ запросами, обход по кругу,
 * паузы ячеек по таблице. opts.sleep/fetchImpl подменяются в тестах.
 */
export async function ask(prompt, opts = {}) {
  const {
    env = process.env, json = true, temperature = 0.85,
    fetchImpl = fetch, sleepImpl = sleep, now = () => Date.now(),
    pauses = new Map(), deadline = now() + 600000, log = () => {},
    timeoutMs = json ? 90000 : 180000
  } = opts;
  const keys = keysFromEnv(env);
  if (!keys.length) throw new Error('нет ключей Gemini: задайте GEMINI_API_KEY (и опционально GEMINI_KEY_2/3) в секретах');
  const models = await loadModels(keys[0], deadline + 60000, env);
  const ring = buildRing(models, keys);
  if (!ring.length) throw new Error('список текстовых моделей пуст');
  let lastAt = 0;
  const ordered = [...ring.slice(opts.pointer || 0), ...ring.slice(0, opts.pointer || 0)];
  const reasons = [];
  for (const cell of ordered) {
    if (now() >= deadline) break;
    const p = pauses.get(cell.id);
    if (p && p.until > now()) { reasons.push(`${cell.id} → пауза до ${new Date(p.until).toISOString()} (${p.reason})`); continue; }
    const gap = MIN_GAP_MS - (now() - lastAt);
    if (gap > 0) await sleepImpl(gap);
    lastAt = now();
    let status, body;
    try {
      ({ status, body } = await callModel(cell, prompt, { fetchImpl, json, temperature, timeoutMs: Math.max(10000, Math.min(timeoutMs, deadline - now())) }));
    } catch (e) {
      pauses.set(cell.id, { until: now() + 5000, reason: 'network' });
      reasons.push(`${cell.id} → сеть: ${e.message}`);
      continue;
    }
    if (status === 200) {
      const blocked = !!body?.promptFeedback?.blockReason || (body?.candidates || []).some((c) => c.finishReason === 'SAFETY');
      if (blocked) throw new Error('контент заблокирован фильтром безопасности Gemini — измените формулировку темы');
      const text = textOf(body);
      if (json) {
        const value = extractJson(text);
        if (value) { log(`Gemini OK: ${cell.model}`); return { value, cell: cell.id }; }
        pauses.set(cell.id, pauseFor(400, { error: { message: 'invalid json' } }, now()));
        reasons.push(`${cell.id} → невалидный JSON`);
        continue;
      }
      if (text.trim()) { log(`Gemini OK: ${cell.model}`); return { value: text, cell: cell.id }; }
      reasons.push(`${cell.id} → пустой ответ`);
      continue;
    }
    const pause = pauseFor(status, body, now());
    pauses.set(cell.id, pause);
    reasons.push(`${cell.id} → HTTP ${status}: ${pause.reason}`);
    if (status === 401 || status === 403) continue;
  }
  const daily = reasons.filter((r) => r.includes('per-day') || r.includes('limit-zero'));
  throw new Error(
    'все ячейки Gemini недоступны' +
    (daily.length ? ' (похоже, дневная квота — сброс ~10:00 Киева)' : '') +
    ':\n  ' + reasons.slice(0, 12).join('\n  ')
  );
}

// askJson возвращает сам JSON-объект, askText — строку (без обёртки {value, cell})
export const askJson = async (prompt, opts) => (await ask(prompt, { ...opts, json: true })).value;
export const askText = async (prompt, opts) => (await ask(prompt, { ...opts, json: false, temperature: 0.6 })).value;
