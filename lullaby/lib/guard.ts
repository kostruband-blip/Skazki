// F-16: ограничение частоты применяется ДО разбора JSON (порядок в роутах):
// 1) guardBodySize — отсечение слишком больших тел без парсинга;
// 2) allowRequest — лимит по IP (для платного пути);
// 3) parseJsonBody — разбор с контролем ошибок.
export type BodySizeOk = { ok: true; raw: string };
export type BodyFail = { ok: false; status: 400 | 413; error: string };
export type ParseOk<T> = { ok: true; body: T };
export type ParseFail = { ok: false; status: 400; error: string };

const encoder = new TextEncoder();

export function byteLength(raw: string): number {
  return encoder.encode(raw).length;
}

export async function guardBodySize(req: Request, maxBytes: number): Promise<BodySizeOk | BodyFail> {
  const cl = req.headers.get('content-length');
  if (cl !== null) {
    const n = Number(cl);
    if (!Number.isFinite(n) || n < 0) return { ok: false, status: 400, error: 'Некорректный запрос.' };
    if (n > maxBytes) return { ok: false, status: 413, error: 'Слишком большой запрос.' };
  }
  let raw: string;
  try { raw = await req.text(); } catch { return { ok: false, status: 400, error: 'Некорректный запрос.' }; }
  if (byteLength(raw) > maxBytes) return { ok: false, status: 413, error: 'Слишком большой запрос.' };
  return { ok: true, raw };
}

export function parseJsonBody<T = Record<string, unknown>>(raw: string): ParseOk<T> | ParseFail {
  if (!raw.trim()) return { ok: false, status: 400, error: 'Некорректный запрос.' };
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return { ok: false, status: 400, error: 'Некорректный запрос.' }; }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, status: 400, error: 'Некорректный запрос.' };
  return { ok: true, body: body as T };
}
