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
  // Все ключи вида GEMINI_KEY_<N> (2,3,4…) — кольцо чередует их по кругу,
  // чтобы брать квоту той модели, у которой есть лимит
  const extra = Object.keys(env)
    .filter((k) => /^GEMINI_KEY_\d+$/.test(k))
    .sort((a, b) => Number(a.split('_').pop()) - Number(b.split('_').pop()));
  return ['GEMINI_API_KEY', ...extra].map((k) => env[k]).filter(Boolean);
}

// Таблица пауз из спецификации фабрики.
export function pauseFor(status, body, now = Date.now()) {
  const err = (body && body.error) || {};
  const text = JSON.stringify({ message: err.message, details: err.details, code: err.code });
  const detail = String(err.message || '').replace(/\s+/g, ' ').slice(0, 240);
  if (status === 429) {
    // Суточная квота (в т.ч. "limit 0 per 1d") сбрасывается в тихоокеанскую полночь — раньше общего limit-0
    if (/per.?day|per\s*1d|daily/i.test(text)) {
      return { until: carousel.nextPacificMidnight(now), reason: 'per-day-pacific', detail };
    }
    if (/limit["']?\s*[:=]\s*["']?0(?:\D|$)/i.test(text) || /quotaLimitValue["']?\s*:\s*0/.test(text)) {
      return { until: now + 24 * 3600 * 1000, reason: 'limit-zero-24h', detail };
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

const nameOf = (m) => String(m.name || '').replace(/^models\//, '');
const uniq = (list) => [...new Set(list.map(nameOf))];

// Общий стек: запрос списка моделей у API → классификация текст/картинки → кэш 6 ч.
async function loadStacks(key, deadline, { force = false } = {}) {
  if (!force && existsSync(CACHE)) {
    try {
      const c = JSON.parse(readFileSync(CACHE, 'utf8'));
      if (Date.now() - c.at < CACHE_TTL && Array.isArray(c.text) && Array.isArray(c.image) && c.text.length) return c;
    } catch { /* кэш битый — перезапрос */ }
  }
  // переиспользуем архитектуру web/lib/models.js (постраничный список, classify/rank/makeRing, фолбэк)
  const st = await modelsLib.load(key, deadline);
  const text = uniq(
    (st.rings && st.rings.text && st.rings.text.length) ? st.rings.text : modelsLib.rank(st.models, 'text')
  );
  if (!text.length) {
    const banned = /tts|audio|embed|veo|lyria|live|video|aqa|robotics|computer|customtools/i;
    text.push(...uniq(st.models.filter((m) =>
      Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent') &&
      !banned.test(String(m.name || '')))));
  }
  // картинки: gemini-модели с выводом изображений + любые, у которых есть generateImage/imagen/image
  const imageCapable = st.models.filter((m) => {
    const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
    return methods.includes('generateImage') || /imagen|image|banana|diffusion/i.test(nameOf(m));
  });
  const image = uniq([...((st.rings && st.rings.image) || []), ...imageCapable]);
  const out = { at: Date.now(), source: st.source || 'google', text, image };
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(out, null, 2));
  return out;
}

// Принудительный запрос доступных моделей и запись стеков в общий кэш (factory/stacks.mjs)
export async function refreshStacks(env = process.env) {
  const keys = keysFromEnv(env);
  if (!keys.length) throw new Error('нет ключей Gemini: задайте GEMINI_API_KEY (и опционально GEMINI_KEY_2…N) в секретах');
  modelsLib.invalidate();
  return loadStacks(keys[0], Date.now() + 60000, { force: true });
}

// Состояние кольца живёт между запросами в одном процессе:
// паузы ячеек, курсор последнего успеха, время последнего запроса (пауза ≥7с).
export function createRingState() {
  return { pauses: new Map(), cursor: null, lastAt: 0 };
}
const ringState = createRingState();

// Добираем ячейки до ≥10 (спецификация), чередуя, без одинаковых подряд, если возможно.
export function padRing(ring, minCells = 10) {
  if (!ring.length || ring.length >= minCells) return ring;
  const out = [...ring];
  while (out.length < minCells) {
    const prev = out[out.length - 1].id;
    out.push(out.find((c) => c.id !== prev) || out[0]);
  }
  return out;
}

function extractJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callModel(cell, prompt, opts) {
  const { fetchImpl, json, temperature, timeoutMs = 60000, image } = opts;
  const config = json
    ? { responseMimeType: 'application/json', temperature, maxOutputTokens: 16384 }
    : { temperature, maxOutputTokens: 16384 };
  // opts.image: { mime, data } (base64) — референс-картинка перед текстом промта
  const parts = image && image.data
    ? [{ inlineData: { mimeType: image.mime, data: image.data } }, { text: prompt }]
    : [{ text: prompt }];
  const res = await fetchImpl(`${API}models/${encodeURIComponent(cell.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cell.key },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: config }),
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
    state = ringState, deadline = now() + 600000, log = () => {},
    timeoutMs = json ? 90000 : 180000
  } = opts;
  const pauses = opts.pauses || state.pauses;
  const keys = keysFromEnv(env);
  if (!keys.length) throw new Error('нет ключей Gemini: задайте GEMINI_API_KEY (и опционально GEMINI_KEY_2…N) в секретах');
  const stacks = await loadStacks(keys[0], deadline + 60000);
  log(`стек Gemini (${stacks.source}): текст ${stacks.text.length}, картинки ${stacks.image.length}`);
  const ring = padRing(buildRing(stacks.text, keys));
  if (!ring.length) throw new Error('список текстовых моделей пуст');
  // липкий круг: если ячейка оказалась доступной — следующий запрос идёт именно в неё
  let start = state.cursor ? ring.findIndex((c) => c.id === state.cursor) : -1;
  if (start < 0) start = opts.pointer || 0;
  const ordered = [...ring.slice(start), ...ring.slice(0, start)];
  const reasons = [];
  for (const cell of ordered) {
    if (now() >= deadline) break;
    const p = pauses.get(cell.id);
    if (p && p.until > now()) { reasons.push(`${cell.id} → пауза до ${new Date(p.until).toISOString()} (${p.reason}${p.detail ? ': ' + p.detail : ''})`); continue; }
    const gap = MIN_GAP_MS - (now() - state.lastAt);
    if (gap > 0) await sleepImpl(gap);
    state.lastAt = now();
    let status, body;
    const cellOpts = { fetchImpl, json, temperature, timeoutMs: Math.max(10000, Math.min(timeoutMs, deadline - now())) };
    try {
      ({ status, body } = await callModel(cell, prompt, { ...cellOpts, image: opts.image }));
      // Модель без поддержки картинок (400) — повторяем тем же ячейке текстом без референса
      if (status === 400 && opts.image) {
        ({ status, body } = await callModel(cell, prompt, cellOpts));
      }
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
        if (value) { state.cursor = cell.id; log(`Gemini OK: ${cell.model}`); return { value, cell: cell.id }; }
        pauses.set(cell.id, pauseFor(400, { error: { message: 'invalid json' } }, now()));
        reasons.push(`${cell.id} → невалидный JSON`);
        continue;
      }
      if (text.trim()) { state.cursor = cell.id; log(`Gemini OK: ${cell.model}`); return { value: text, cell: cell.id }; }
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

/**
 * Генерация РАСТРОВОЙ картинки (водяные краски/гуашь) через стек image-моделей.
 * opts.images: [{mime,data}] — референсы стиля (inlineData до текста).
 * Возвращает Buffer (PNG).
 */
export async function generateImage(prompt, opts = {}) {
  const {
    env = process.env, images = [], sleepImpl = sleep, now = () => Date.now(),
    state = ringState, deadline = now() + 600000, log = () => {}, fetchImpl = fetch,
    timeoutMs = 180000, temperature = 0.9
  } = opts;
  const keys = keysFromEnv(env);
  if (!keys.length) throw new Error('нет ключей Gemini: задайте GEMINI_API_KEY (и опционально GEMINI_KEY_2…N)');
  const stacks = await loadStacks(keys[0], deadline + 60000);
  const ring = padRing(buildRing(stacks.image, keys));
  if (!ring.length) throw new Error('список image-моделей пуст');
  const reasons = [];
  for (const cell of ring) {
    if (now() >= deadline) break;
    const p = state.pauses.get(cell.id);
    if (p && p.until > now()) { reasons.push(`${cell.id} → пауза до ${new Date(p.until).toISOString()} (${p.reason}${p.detail ? ': ' + p.detail : ''})`); continue; }
    const gap = MIN_GAP_MS - (now() - state.lastAt);
    if (gap > 0) await sleepImpl(gap);
    state.lastAt = now();
    const parts = [
      ...(images || []).filter((i) => i && i.data).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })),
      { text: prompt }
    ];
    let status, body;
    try {
      const res = await fetchImpl(`${API}models/${encodeURIComponent(cell.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cell.key },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'], temperature }
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      status = res.status;
      try { body = await res.json(); } catch { body = null; }
    } catch (e) {
      state.pauses.set(cell.id, { until: now() + 5000, reason: 'network' });
      reasons.push(`${cell.id} → сеть: ${e.message}`);
      continue;
    }
    if (status === 200) {
      const partsOut = body?.candidates?.[0]?.content?.parts || [];
      const img = partsOut.find((x) => x.inlineData?.data || x.inline_data?.data);
      const b64 = img?.inlineData?.data || img?.inline_data?.data;
      if (b64) { log(`image OK: ${cell.model}`); return Buffer.from(b64, 'base64'); }
      state.pauses.set(cell.id, pauseFor(400, { error: { message: 'no image part' } }, now()));
      reasons.push(`${cell.id} → в ответе нет изображения`);
      continue;
    }
    const pause = pauseFor(status, body, now());
    state.pauses.set(cell.id, pause);
    const msg = String(body?.error?.message || '').replace(/\s+/g, ' ').slice(0, 240);
    reasons.push(`${cell.id} → HTTP ${status}: ${pause.reason}${msg ? ` — ${msg}` : ''}`);
    if (status === 401 || status === 403) continue;
  }
  const daily = reasons.filter((r) => r.includes('per-day') || r.includes('limit-zero'));
  throw new Error(
    'все image-модели недоступны' +
    (daily.length ? ' (похоже, дневная квота — сброс ~10:00 Киева)' : '') +
    ':\n  ' + reasons.slice(0, 12).join('\n  ')
  );
}

// askJson возвращает сам JSON-объект, askText — строку (без обёртки {value, cell})
export const askJson = async (prompt, opts) => (await ask(prompt, { ...opts, json: true })).value;
export const askText = async (prompt, opts) => (await ask(prompt, { ...opts, json: false, temperature: 0.6 })).value;
