// GET /api/v1/stories/:id/audio/:assetId — отдача приватного аудио (PR-05, §4.2).
// Доступ ТОЛЬКО после проверки принадлежности сказки семье (authorize).
// Локальная реализация «подписанного URL»: авторизованный endpoint с cookie-сессией;
// при подключении S3-провайдера — redirect на короткоживущий подписанный URL.
import { getAuthContext } from '../../../../../../../server/auth/context';
import { ensureFamily } from '../../../../../../../server/family/service';
import { getAudio } from '../../../../../../../server/library/audio-service';
import { requireDb, isDb, jsonError } from '../../../../../../../server/auth/http';

export async function GET(req: Request, ctx: { params: Promise<{ id: string; assetId: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id, assetId } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);
  const result = await getAudio(db, family.id, id, assetId);
  if (!result) return jsonError('not_found', 'Аудио не найдено.', 404);
  return new Response(new Uint8Array(result.data), {
    status: 200,
    headers: {
      'content-type': 'audio/mpeg',
      'content-length': String(result.data.length),
      'cache-control': 'private, max-age=3600',
      'x-checksum-sha256': result.asset.checksum,
    },
  });
}
