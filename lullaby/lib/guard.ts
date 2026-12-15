// F-16/F-18: ограничение частоты применяется ДО разбора JSON (порядок в роутах):
// 1) guardBodySize — потоковое чтение тела с контролем байтов на каждом чанке;
// 2) allowRequest — лимит по IP (для платного пути);
// 3) parseJsonBody — разбор с контролем ошибок.
// F-18: при превышении лимита чтение прекращается немедленно, поток отменяется.
// F-22: чанки не накапливаются — декодирование инкрементально (TextDecoder stream),
// поэтому одновременно существуют только: строка результата (≤ лимита символов),
// текущий чанк и внутренний буфер декодера (≤ 4 байт). Пиковое потребление памяти
// ограничено примерно лимитом тела и НЕ равен «лимит + один буфер» буквально:
// строка UTF-8 и её байтовое представление — разные сущности, технические накладные
// расходы рантайма не нормируются. Гарантия: чтение сверх лимита не производится.
export type BodySizeOk = { ok: true; raw: string };
export type BodyFail = { ok: false; status: 400 | 413; error: string };
export type ParseOk<T> = { ok: true; body: T };
export type ParseFail = { ok: false; status: 400; error: string };

const encoder = new TextEncoder();

export function byteLength(raw: string): number {
  return encoder.encode(raw).length;
}

// F-18: потоковое чтение с немедленным прекращением при превышении лимита.
export async function guardBodySize(req: Request, maxBytes: number): Promise<BodySizeOk | BodyFail> {
  // Content-Length — ранний отказ ДО чтения тела (но не полагаемся только на него)
  const cl = req.headers.get('content-length');
  if (cl !== null) {
    const n = Number(cl);
    if (!Number.isFinite(n) || n < 0) return { ok: false, status: 400, error: 'Некорректный запрос.' };
    if (n > maxBytes) return { ok: false, status: 413, error: 'Слишком большой запрос.' };
  }
  const stream = req.body;
  if (!stream) return { ok: true, raw: '' }; // отсутствие тела → пустое (parseJsonBody даст 400)

  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true }); // F-22: декодирование на лету, без накопления чанков
  let raw = '';
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        // превышение: чтение прекращается, остаток потока отменяется
        raw = '';
        try { await reader.cancel('body too large'); } catch { /* поток уже оборван */ }
        return { ok: false, status: 413, error: 'Слишком большой запрос.' };
      }
      raw += decoder.decode(value, { stream: true }); // символ на границе чанка корректно доращивается
    }
    raw += decoder.decode(); // финальная проверка хвоста UTF-8
    return { ok: true, raw };
  } catch {
    // разорванный поток / ошибка чтения / отмена запроса / невалидный UTF-8 — контролируемый отказ
    try { await reader.cancel('read error'); } catch {}
    return { ok: false, status: 400, error: 'Некорректный запрос.' };
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

export function parseJsonBody<T = Record<string, unknown>>(raw: string): ParseOk<T> | ParseFail {
  if (!raw.trim()) return { ok: false, status: 400, error: 'Некорректный запрос.' };
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return { ok: false, status: 400, error: 'Некорректный запрос.' }; }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, status: 400, error: 'Некорректный запрос.' };
  return { ok: true, body: body as T };
}
