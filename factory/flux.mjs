// Генерация изображений через Cloudflare Workers AI — модель FLUX.1-schnell.
// Причина перехода: Gemini закрыл image-генерацию на бесплатном тарифе (limit: 0).
// Текстовые вызовы (askJson/askText) остаются на Gemini — они бесплатны и работают.
//
// Требуемые переменные окружения (GitHub Secrets):
//   CLOUDFLARE_ACCOUNT_ID — ID аккаунта Cloudflare (Workers → Account ID)
//   CLOUDFLARE_API_TOKEN  — токен с правами Account: Workers AI: Read + Run
//
// Ответ Workers AI: бинарь изображения (image/*) либо JSON {result:{image:base64}}.
// Стиль передаётся ТЕКСТОМ промта (rasterPrompt уже включает дословный стиль):
// у flux-1-schnell нет входа reference-изображения.
const CF_API = (accountId) =>
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function cfFromEnv(env = process.env) {
  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const token = String(env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !token) {
    throw new Error(
      'нет CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN — добавьте оба в Settings → Secrets → Actions'
    );
  }
  return { accountId, token };
}

// Схема @cf/black-forest-labs/flux-1-schnell на Workers AI принимает ТОЛЬКО {prompt}:
// width/height/num_steps/guidance дают HTTP400 «Additional or unevaluated properties».
export function buildFluxBody(prompt) {
  return { prompt: String(prompt).slice(0, 6000) };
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
 * Генерирует картинку и возвращает Buffer (сырые байты PNG/JPEG) —
 * контракт совместим с generateImage из gemini.mjs (encodePng принимает Buffer).
 */
export async function generateImage(prompt, opts = {}) {
  const {
    env = process.env,
    log = () => {},
    fetchImpl = fetch,
    sleepImpl = sleep,
    timeoutMs = 180000,
    retries = 3
  } = opts;
  const { accountId, token } = cfFromEnv(env);
  const body = buildFluxBody(prompt, opts);
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    let res;
    try {
      res = await fetchImpl(CF_API(accountId), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
      // Дневной лимит Workers AI не восстанавливается внутри запуска — прекращаем сразу,
      // чтобы пайплайн успел закоммитить готовое и продолжил со следующего дня.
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
      lastErr = new Error(
        `FLUX HTTP ${res.status}: ${txt.replace(/\s+/g, ' ').slice(0, 240)}`
      );
      log(`FLUX попытка ${attempt}/${retries}: ${lastErr.message}`);
      if (attempt < retries) await sleepImpl(4000 * attempt);
      continue;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      // Ошибка авторизации/запроса — повторы бесполезны
      throw new Error(`FLUX HTTP ${res.status}: ${txt.replace(/\s+/g, ' ').slice(0, 300)}`);
    }
    const buf = await parseFluxImage(res);
    log(`FLUX image OK: ${buf.length}B`);
    return buf;
  }
  throw lastErr || new Error('FLUX: неизвестная ошибка');
}
