// lib/cover-provider.ts — провайдеры генерации обложек.
//
// Требования владельца: ТОЛЬКО бесплатная генерация, без карты и без оплаты.
// Поэтому реализован бесплатный тариф Cloudflare Workers AI (flux-1-schnell):
// API-токен + Account ID, карта не нужна, водяного знака нет, дневной сброс.
//
// Анти-привязка (architecture.md §7): интерфейс CoverProvider отделён от поставщика,
// провайдер выбирается переменной окружения IMAGE_GEN_MODE. Пока генератор выключен
// (значение по умолчанию) — НИ ОДНОГО внешнего вызова не происходит и в интерфейсе
// остаются готовые обложки public/worlds/*.jpg.
//
// Секреты: CF_AI_TOKEN используется ТОЛЬКО на сервере и никогда не попадает в браузер.
export type CoverProviderId = 'cloudflare';
export type CoverFailReason = 'not_configured' | 'provider_error' | 'timeout' | 'bad_image';
export type CoverGenResult = { ok: true; bytes: Uint8Array; contentType: string } | { ok: false; reason: CoverFailReason };

export interface CoverProvider {
  id: CoverProviderId;
  generate(prompt: string, opts?: { seed?: number }): Promise<CoverGenResult>;
}

export const CLOUDFLARE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const COVER_TIMEOUT_MS = 30000;
export const COVER_MAX_BYTES = 1500000; // защита от «тяжёлого» ответа провайдера
export const COVER_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

type Env = Record<string, string | undefined>;
export type ProviderDeps = { fetchImpl?: typeof fetch; env?: Env; timeoutMs?: number };

/** Режим генерации: по умолчанию выключен — ничего не меняется без решения владельца. */
export function coverProviderMode(env: Env = process.env): 'off' | 'cloudflare' {
  const mode = (env.IMAGE_GEN_MODE || '').toLowerCase();
  if (mode === 'cloudflare') return 'cloudflare';
  return 'off';
}

export function cloudflareConfigured(env: Env = process.env): boolean {
  return Boolean(env.CF_ACCOUNT_ID && env.CF_AI_TOKEN);
}

export function imageGenEnabled(env: Env = process.env): boolean {
  return coverProviderMode(env) === 'cloudflare' && cloudflareConfigured(env);
}

/** Разбор ответа провайдера: бинарь изображения ИЛИ JSON с base64 (оба варианта API). */
export function decodeImageResponse(contentType: string, body: ArrayBuffer | Uint8Array): CoverGenResult {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  if (bytes.byteLength === 0 || bytes.byteLength > COVER_MAX_BYTES) return { ok: false, reason: 'bad_image' };
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  if (COVER_CONTENT_TYPES.includes(type)) return { ok: true, bytes, contentType: type };
  // JSON-ответ Workers AI: { result: { image: "<base64>" } }
  try {
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text) as { result?: { image?: unknown }; image?: unknown };
    const b64 = typeof parsed?.result?.image === 'string' ? parsed.result.image : typeof parsed?.image === 'string' ? parsed.image : '';
    if (!b64) return { ok: false, reason: 'bad_image' };
    const bin = typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : null;
    if (!bin || bin.byteLength === 0 || bin.byteLength > COVER_MAX_BYTES) return { ok: false, reason: 'bad_image' };
    const head = bin.subarray(0, 4);
    const sniffed = head[0] === 0x89 && head[1] === 0x50 ? 'image/png' : head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : head[0] === 0x52 && head[1] === 0x49 ? 'image/webp' : '';
    if (!sniffed) return { ok: false, reason: 'bad_image' };
    return { ok: true, bytes: new Uint8Array(bin), contentType: sniffed };
  } catch {
    return { ok: false, reason: 'bad_image' };
  }
}

/** Cloudflare Workers AI: бесплатный тариф, без карты, flux-1-schnell, 1024×1024. */
export function createCloudflareProvider(accountId: string, token: string, deps: ProviderDeps = {}): CoverProvider {
  const fetchImpl = deps.fetchImpl || fetch;
  const timeoutMs = deps.timeoutMs || COVER_TIMEOUT_MS;
  return {
    id: 'cloudflare',
    async generate(prompt: string, opts: { seed?: number } = {}): Promise<CoverGenResult> {
      if (!accountId || !token) return { ok: false, reason: 'not_configured' };
      const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${CLOUDFLARE_MODEL}`;
      try {
        const body: Record<string, unknown> = { prompt, steps: 4 }; // 4 шага — бесплатный экономный режим
        if (typeof opts.seed === 'number' && Number.isFinite(opts.seed)) body.seed = Math.floor(opts.seed);
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return { ok: false, reason: 'provider_error' };
        const buf = await res.arrayBuffer();
        return decodeImageResponse(res.headers.get('content-type') || '', buf);
      } catch (e) {
        const name = (e as { name?: string })?.name || '';
        return { ok: false, reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'provider_error' };
      }
    },
  };
}

/**
 * Выбор провайдера по окружению. null = генератор выключен или не настроен —
 * это штатный режим: внешних вызовов нет, в интерфейсе готовые обложки.
 */
export function resolveCoverProvider(env: Env = process.env, deps: ProviderDeps = {}): CoverProvider | null {
  if (injected) return injected;
  if (coverProviderMode(env) !== 'cloudflare') return null;
  const accountId = env.CF_ACCOUNT_ID || '';
  const token = env.CF_AI_TOKEN || '';
  if (!accountId || !token) return null;
  return createCloudflareProvider(accountId, token, deps);
}

// --- тестовая инъекция (по образцу setObjectStorage в server/storage) -------------
// Нужна, чтобы проверялся ВЕСЬ путь роута без обращений в сеть. Только для тестов:
// в обычной работе injected === null и выбор идёт по окружению.
let injected: CoverProvider | null = null;
export function setCoverProvider(p: CoverProvider | null): void {
  injected = p;
}
