// /api/v1/stories/:id/audio — список аудио и загрузка готового MP3 (PR-05, §4.2).
// Файл сохраняется приватно; повторное использование по params_hash (без дублей).
import { getAuthContext } from '../../../../../../server/auth/context';
import { ensureFamily } from '../../../../../../server/family/service';
import { saveAudio, listAudio, MAX_AUDIO_BYTES } from '../../../../../../server/library/audio-service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../../server/auth/http';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);
  const assets = await listAudio(db, family.id, id);
  return jsonOk({
    audio: assets.map((a) => ({
      id: a.id,
      voice: a.voice,
      language: a.language,
      speed: a.speed,
      duration: a.duration,
      format: a.format,
      file_size: a.fileSize,
      checksum: a.checksum,
    })),
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);

  // тело: JSON { data_base64, voice, language, speed, duration?, model?, params_version? }
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonError('validation', 'Некорректный JSON.', 400);
  }
  const dataB64 = typeof payload.data_base64 === 'string' ? payload.data_base64 : '';
  if (!dataB64) return jsonError('validation', 'Не переданы аудиоданные.', 400);
  const approxBytes = Math.floor((dataB64.length * 3) / 4);
  if (approxBytes > MAX_AUDIO_BYTES + 1024) return jsonError('validation', 'Файл слишком большой (максимум 32 МБ).', 413);
  const data = Buffer.from(dataB64, 'base64');
  const result = await saveAudio(db, family.id, id, data, {
    voice: String(payload.voice ?? 'nova'),
    language: String(payload.language ?? 'ru'),
    speed: Number(payload.speed ?? 1),
    duration: payload.duration == null ? null : Number(payload.duration),
    model: payload.model == null ? undefined : String(payload.model),
    paramsVersion: payload.params_version == null ? undefined : String(payload.params_version),
  });
  if ('error' in result) {
    const notFound = result.error === 'not_found';
    return jsonError(notFound ? 'not_found' : 'validation', notFound ? 'Сказка не найдена.' : result.error, notFound ? 404 : 400);
  }
  return jsonOk(
    {
      audio: {
        id: result.asset.id,
        voice: result.asset.voice,
        language: result.asset.language,
        speed: result.asset.speed,
        checksum: result.asset.checksum,
      },
      reused: result.reused,
    },
    { status: result.reused ? 200 : 201 },
  );
}
