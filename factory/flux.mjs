// Генерация изображений через Cloudflare Workers AI.
// Две модели:
//   - FLUX.1-schnell (JSON): тело {prompt, steps: 8}. Поле 'seed' REST-схема отвергает
//     (HTTP 400, проверено 12.12.2026) — seed пишется в журнал как метка генерации.
//   - FLUX.2 [klein] 4B (multipart/form-data): prompt, width, height, seed (передаётся!)
//     и до 4 картинок-образцов input_image_0..3 (<512×512) — можно задать стиль образцом.
//     Шаги фиксированы = 4, настроить нельзя.
// Prompt — не длиннее 2048 символов: описание стиля стоит в начале промта,
// поэтому обрезается только хвост и стиль не теряется.
//
// Секреты GitHub (Settings → Secrets → Actions):
//   CLOUDFLARE_ACCOUNT_ID — ID аккаунта Cloudflare (Workers → Account ID)
//   CLOUDFLARE_API_TOKEN  — токен с правами Account: Workers AI: Read + Run
//                           (синоним: CLOUDFLARE_AI_TOKEN)
export const MODEL_NAME = '@cf/black-forest-labs/flux-1-schnell';
export const MODEL_KLEIN = '@cf/black-forest-labs/flux-2-klein-4b';

const CF_API = (accountId, model = MODEL_NAME) =>
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;

export const MAX_PROMPT = 2048;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function cfFromEnv(env = process.env) {
  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const token = String(env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_AI_TOKEN || '').trim();
  if (!accountId || !token) {
    throw new Error(
      'нет CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN — добавьте оба в Settings → Secrets → Actions'
    );
  }
  return { accountId, token };
}

// Обрезка промта до 2048 символов по границе слова.
// Стиль описывается ПЕРВЫМ (так строит rasterPrompt) — обрезка хвоста его не трогает.
export function truncatePrompt(prompt, max = MAX_PROMPT) {
  let p = String(prompt).replace(/\s+/g, ' ').trim();
  if (p.length <= max) return p;
  let cut = p.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  if (sp > max * 0.5) cut = cut.slice(0, sp);
  return cut.trimEnd();
}

// Детерминированный seed от «слаг + номер картинки» (FNV-1a, 32 бита).
export function seedFor(...parts) {
  const s = parts.join(':');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Тело запроса к schnell — строго {prompt, steps}: лишние поля → HTTP 400.
export function buildFluxBody(prompt, { steps = 8 } = {}) {
  return { prompt: truncatePrompt(prompt), steps };
}

// Тело запроса к klein-4b — multipart/form-data (схема: docs changelog 2026-01-15).
// Образцы стиля: input_image_0..3, каждый строго меньше 512×512.
export function buildKleinForm(prompt, { seed = 0, width = 1024, height = 768, refs = [] } = {}) {
  const form = new FormData();
  form.append('prompt', truncatePrompt(prompt));
  form.append('width', String(width));
  form.append('height', String(height));
  form.append('seed', String(seed >>> 0));
  refs.slice(0, 4).forEach((buf, i) => {
    form.append(`input_image_${i}`, new Blob([buf], { type: 'image/png' }), `style-${i}.png`);
  });
  return form;
}

export async function parseFluxImage(res) {
  const ct = String(res.headers.get('content-type') || '');
  if (ct.startsWith('image/')) return Buffer.from(await res.arrayBuffer());
  let j = null;
  try { j = await res.json(); } catch { /* не JSON */ }
  const b64 = j?.result?.image || j?.image || j?.data?.[0]?.b64_json;
  if (b64) return Buffer.from(b64, 'base64');
  const msg = String(j?.errors?.[0]?.message || j?.error?.message || j?.result?.errors?.[0]?.message || ct || '')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  throw new Error(`FLUX: не удалось разобрать ответ (HTTP ${res.status}${msg ? `: ${msg}` : ''})`);
}

/**
 * Генерирует картинку и возвращает Buffer (сырые байты JPEG/PNG —
 * encodePng в refresh-images.mjs перекодирует в настоящий PNG).
 * opts: { env, log, fetchImpl, sleepImpl, timeoutMs, retries, seed, steps,
 *         model: 'schnell' | 'klein', refs: Buffer[] (образцы стиля, ≤512px),
 *         width, height }
 */
export async function generateImage(prompt, opts = {}) {
  const {
    env = process.env,
    log = () => {},
    fetchImpl = fetch,
    sleepImpl = sleep,
    timeoutMs = 180000,
    retries = 3,
    seed = 0,
    steps = 8,
    model = 'schnell',
    refs = [],
    width = 1024,
    height = 768
  } = opts;
  const { accountId, token } = cfFromEnv(env);
  const klein = model === 'klein';
  const modelName = klein ? MODEL_KLEIN : MODEL_NAME;
  const body = klein
    ? buildKleinForm(prompt, { seed, width, height, refs })
    : JSON.stringify(buildFluxBody(prompt, { steps }));
  log(
    `FLUX ${modelName} seed=${seed >>> 0}${klein ? '' : ' (метка журнала; schnell API не принимает seed)'} ` +
    `образцов стиля: ${klein ? refs.length : 0}, промт: ${String(prompt).length} символов`
  );
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    let res;
    try {
      res = await fetchImpl(CF_API(accountId, modelName), {
        method: 'POST',
        headers: klein
          ? { Authorization: `Bearer ${token}` }
          : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (e) {
      lastErr = new Error(`сеть: ${e.message}`);
      if (attempt < retries) {
        log(`FLUX попытка ${attempt}/${retries}: ${lastErr.message}`);
        await sleepImpl(4000 * attempt);
      }
      continue;
    }
    if (res.status === 429) {
      const txt = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 240);
      // Дневной лимит Workers AI (10 000 нейронов, сброс 00:00 UTC) не восстановится
      // внутри запуска — прекращаем сразу, сохраняя частичный результат.
      if (/quota|neuron|limit|exceeded/i.test(txt) || attempt >= 2) {
        throw new Error(`QUOTA_EXHAUSTED: FLUX HTTP 429: ${txt}`);
      }
      lastErr = new Error(`FLUX HTTP 429: ${txt}`);
      log(`FLUX попытка ${attempt}/${retries}: ${lastErr.message}`);
      await sleepImpl(3000);
      continue;
    }
    if (res.status >= 500) {
      const txt = await res.text().catch(() => '');
      lastErr = new Error(`FLUX HTTP ${res.status}: ${txt.replace(/\s+/g, ' ').slice(0, 240)}`);
      log(`FLUX попытка ${attempt}/${retries}: ${lastErr.message}`);
      if (attempt < retries) await sleepImpl(4000 * attempt);
      continue;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      // Ошибка запроса/авторизации — повторы бесполезны
      throw new Error(`FLUX HTTP ${res.status}: ${txt.replace(/\s+/g, ' ').slice(0, 300)}`);
    }
    const buf = await parseFluxImage(res);
    log(`FLUX image OK: ${buf.length}B`);
    return buf;
  }
  throw lastErr || new Error('FLUX: неизвестная ошибка');
}
