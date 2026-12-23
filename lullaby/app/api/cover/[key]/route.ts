// app/api/cover/[key]/route.ts — отдача сгенерированной обложки из кэша.
//
// Обложка — декоративная иллюстрация без детских и персональных данных: ключ это
// sha256 промпта из значений каталога, поэтому доступ по неугадываемому ключу
// безопасен, а публичной галереи или перечисления обложек нет (список не отдаётся).
// Ответ кэшируется надолго: содержимое по ключу неизменно.
import { getDb } from '@/server/db/pool';
import { findCover } from '@/server/covers/service';
import { isCoverKey } from '@/lib/cover-prompt';

export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }): Promise<Response> {
  const { key } = await ctx.params;
  if (!isCoverKey(key)) return new Response('Not found', { status: 404 });
  const db = getDb();
  if (!db) return new Response('Not found', { status: 404 });
  try {
    const cover = await findCover(db, key);
    if (!cover) return new Response('Not found', { status: 404 });
    return new Response(new Uint8Array(cover.data), {
      headers: {
        'Content-Type': cover.contentType,
        'Content-Length': String(cover.data.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        // картинка не должна исполняться как документ, даже если её открыть напрямую
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
