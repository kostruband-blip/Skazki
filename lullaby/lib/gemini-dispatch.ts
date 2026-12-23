// lib/gemini-dispatch.ts — вызов Gemini REST API по принципу фабрики.
//
// Gemini подключается ТОЛЬКО так (тот же принцип, что в factory/gemini_dispatcher.py
// и factory/gemini.mjs):
//   • ключи берутся из окружения по списку KEY_NAMES; сами ключи в логи не пишутся,
//     в логах — только хеш-тег key#a1b2c3;
//   • список моделей запрашивается у API и живёт 6 часов — имена моделей в коде не
//     хардкодятся, поэтому отключение модели Google не ломает сайт;
//   • ячейка карусели — пара «ключ × модель»; обход по кругу от липкого курсора:
//     успех закрепляет рабочую ячейку, а не сдвигает её;
//   • между любыми запросами выдерживается пауза 7 секунд;
//   • ошибка уровня модели ставит на паузу ячейку, ошибка уровня ключа — ключ;
//     у 429 задержка берётся из retryDelay ответа, 401/403/404 — час, прочее — минута.
//
// Только встроенные средства Node (fetch, crypto), без внешних SDK.
import { createHash } from 'node:crypto';

export const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
export const KEY_NAMES = [
  'GEMINI_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3', 'GEMINI_API_KEY_4', 'GEMINI_API_KEY_5',
  'GEMINI_KEY', 'GEMINI_KEY_2', 'GEMINI_KEY_3',
] as const;
export const BAD = [
  'embedding', 'embedcontent', 'imagen', 'imagegen', 'image-generation', 'text-to-speech', 'tts',
  'audio', 'speech', 'transcription', 'veo', 'video', 'lyria', 'music', 'robotics', 'live-api',
  'image', 'nano-banana', 'omni', 'antigravity', 'deep-research', 'computer-use', 'transcribe', 'gemini-2.5-',
] as const;

export type Env = Record<string, string | undefined>;

/** Базовый адрес API. По умолчанию — константа принципа; GEMINI_API_BASE нужен
 *  только для проверок на поддельном сервере и для собственного прокси. */
export function apiBase(env: Env = process.env): string {
  return ((env.GEMINI_API_BASE || '').trim() || API_BASE).replace(/\/+$/, '');
}
export type Cell = { key: string; tag: string; model: string };
export type GeminiResult = { text: string; model: string; totalTokens: number; raw: unknown };

type State = {
  cells: Cell[]; ts: number; cur: number; nxt: number;
  pcd: Map<string, number>; kcd: Map<string, number>;
};
const ST: State = { cells: [], ts: 0, cur: 0, nxt: 0, pcd: new Map(), kcd: new Map() };

const log = (m: string) => { console.info(`[gemini] ${m}`); };

/** Тег ключа для логов: сам ключ в логи не попадает никогда. */
export function keyTag(k: string): string {
  return 'key#' + createHash('sha256').update(k, 'utf8').digest('hex').slice(0, 6);
}

/** Уникальные непустые ключи из окружения в исходном порядке KEY_NAMES. */
export function geminiKeys(env: Env = process.env): string[] {
  const seen: string[] = [];
  for (const n of KEY_NAMES) {
    const v = (env[n] || '').trim();
    if (v && !seen.includes(v)) seen.push(v);
  }
  return seen;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchPage(key: string, token: string, fetchImpl: typeof fetch, env: Env): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams({ pageSize: '1000' });
  if (token) qs.set('pageToken', token);
  let last: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetchImpl(`${apiBase(env)}?${qs.toString()}`, {
        headers: { 'x-goog-api-key': key },
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw new Error(`http ${r.status}`);
      return await r.json() as Record<string, unknown>;
    } catch (e) {
      last = e;
      if (attempt < 3) await sleep(1500);
    }
  }
  throw last instanceof Error ? last : new Error('models.list failed');
}

/** Отбор текстовых моделей и сортировка по принципу (без хардкода имён). */
export function selectModels(payloads: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  for (const p of payloads) {
    for (const m of ((p?.models as Record<string, unknown>[]) || [])) {
      const methods = (m?.supportedGenerationMethods as string[]) || [];
      if (!Array.isArray(methods) || !methods.includes('generateContent')) continue;
      const name = String(m?.name || '');
      const display = String(m?.displayName || '');
      const low = (name + ' ' + display).toLowerCase();
      if (BAD.some((b) => low.includes(b))) continue;
      const short = name.split('/').pop() || '';
      if (short) seen.add(short);
    }
  }
  const rank = (s: string) => (s.toLowerCase() === 'gemini-3.5-flash-lite' ? 0 : (s.toLowerCase().includes('flash') ? 1 : 2));
  return [...seen].sort((a, b) => (rank(a) - rank(b)) || (a < b ? -1 : a > b ? 1 : 0));
}

async function listForKey(key: string, fetchImpl: typeof fetch, env: Env): Promise<Record<string, unknown>[]> {
  const payloads: Record<string, unknown>[] = [];
  const seenTokens = new Set<string>();
  let token = '';
  for (;;) {
    const payload = await fetchPage(key, token, fetchImpl, env);
    payloads.push(payload);
    token = String((payload as { nextPageToken?: string })?.nextPageToken || '');
    if (!token || seenTokens.has(token)) break;
    seenTokens.add(token);
  }
  return payloads;
}

/** Живой список ячеек карусели с кэшем на 6 часов. */
export async function cells(env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<Cell[]> {
  if (ST.cells.length && Date.now() / 1000 - ST.ts < 21600) return ST.cells;
  const keys = geminiKeys(env);
  if (!keys.length) throw new Error('No Gemini API keys found in environment');
  const groups: Cell[][] = [];
  for (const k of keys) {
    let sel: string[] = [];
    try {
      sel = selectModels(await listForKey(k, fetchImpl, env));
    } catch (e) {
      log(`models.list ${keyTag(k)}: failed ${(e as Error)?.name || 'Error'}`);
      sel = [];
    }
    log(`models.list ${keyTag(k)}: selected=${sel.length}`);
    groups.push(sel.map((m) => ({ key: k, tag: keyTag(k), model: m })));
  }
  const width = Math.max(0, ...groups.map((g) => g.length));
  const out: Cell[] = [];
  for (let i = 0; i < width; i++) for (const g of groups) if (i < g.length) out.push(g[i]);
  if (!out.length) throw new Error('No text Gemini models available');
  ST.cells = out;
  ST.ts = Date.now() / 1000;
  ST.cur = ST.cur % out.length;
  return out;
}

const cellKey = (tag: string, model: string) => `${tag}::${model}`;

/** Классификация ошибки: 'model' → пауза ячейки, 'key' → пауза ключа. */
export function classifyError(status: number, bodyText: string): { scope: 'model' | 'key'; seconds: number } {
  const eb = (bodyText || '').toLowerCase();
  const perModel = eb.includes('per_model') || eb.includes('permodel') || eb.includes('per-model') || eb.includes('per model');
  let scope: 'model' | 'key';
  if (perModel) scope = 'model';
  else if (status === 401 || status === 403 || status === 429) scope = 'key';
  else scope = 'model';
  const rm = /"retrydelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(eb) || /retry in (\d+(?:\.\d+)?)s/.exec(eb);
  let seconds: number;
  if (status === 429 && rm) seconds = Number(rm[1]);
  else if (status === 401 || status === 403 || status === 404) seconds = 3600;
  else seconds = 60;
  return { scope, seconds };
}

/** Склейка текста из candidates[0].content.parts (как в спецификации). */
export function textOf(data: unknown): string {
  const parts = (data as { candidates?: { content?: { parts?: unknown[] } }[] })?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((x) => String((x as { text?: unknown })?.text ?? '')).join('');
}

export async function generateContent(
  opts: { prompt: string; temperature?: number; maxOutputTokens?: number; systemInstruction?: string },
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<GeminiResult> {
  const { prompt, temperature = 0.1, maxOutputTokens = 4096, systemInstruction } = opts;
  const list = await cells(env, fetchImpl);
  const order = list.slice(ST.cur).concat(list.slice(0, ST.cur));
  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: String(prompt) }] }],
    generationConfig: { temperature, maxOutputTokens, responseMimeType: 'application/json' },
  };
  if (systemInstruction) body.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
  const skip = new Set<string>();
  for (let i = 0; i < order.length; i++) {
    const c = order[i];
    const now = Date.now() / 1000;
    const ck = cellKey(c.tag, c.model);
    if (skip.has(c.tag) || (ST.kcd.get(c.tag) || 0) > now || (ST.pcd.get(ck) || 0) > now) continue;
    const wait = Math.max(0, ST.nxt - Date.now() / 1000);
    if (wait > 0) await sleep(wait * 1000);
    ST.nxt = Date.now() / 1000 + 7.0;
    try {
      const r = await fetchImpl(`${apiBase(env)}/${encodeURIComponent(c.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      });
      const text = await r.text();
      if (!r.ok) {
        const { scope, seconds } = classifyError(r.status, text);
        if (scope === 'key') { ST.kcd.set(c.tag, Date.now() / 1000 + seconds); skip.add(c.tag); }
        else ST.pcd.set(ck, Date.now() / 1000 + seconds);
        log(`cell ${i + 1}/${order.length} ${c.tag} ${c.model}: http ${r.status} → ${scope} pause ${Math.floor(seconds)}s`);
        continue;
      }
      const data = JSON.parse(text) as Record<string, unknown>;
      const txt = textOf(data);
      if (!txt.trim()) {
        log(`cell ${i + 1}/${order.length} ${c.tag} ${c.model}: empty`);
        continue;
      }
      const idx = list.findIndex((x) => x.key === c.key && x.model === c.model);
      if (idx >= 0) ST.cur = idx;                       // липкий курсор: закрепляем рабочую ячейку
      log(`cell ${i + 1}/${order.length} ${c.tag} ${c.model}: ok chars=${txt.length}`);
      const usage = (data as { usageMetadata?: { totalTokenCount?: number } })?.usageMetadata?.totalTokenCount;
      return { text: txt, model: c.model, totalTokens: typeof usage === 'number' ? usage : 0, raw: data };
    } catch (e) {
      ST.pcd.set(ck, Date.now() / 1000 + 120);
      log(`cell ${i + 1}/${order.length} ${c.tag} ${c.model}: ${(e as Error)?.name || 'Error'} → model pause 120s`);
    }
  }
  throw new Error('All carousel cells failed');
}

/** Сброс состояния карусели (тесты, ручной перезапуск списка моделей). */
export function resetDispatch(): void {
  ST.cells = []; ST.ts = 0; ST.cur = 0; ST.nxt = 0; ST.pcd = new Map(); ST.kcd = new Map();
}

/** Момент, раньше которого следующий запрос не уйдёт (для тестов и диагностики). */
export function nextRequestAt(): number { return ST.nxt; }

/** Состояние карусели для диагностики (без ключей — только теги). */
export function dispatchState(): { cells: number; cur: number; pausedKeys: number; pausedCells: number } {
  return { cells: ST.cells.length, cur: ST.cur, pausedKeys: ST.kcd.size, pausedCells: ST.pcd.size };
}
