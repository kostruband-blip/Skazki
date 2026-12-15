// /api/v1/stories/:id — получение и удаление сказки (PR-05). Чужая → 404.
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily } from '../../../../../server/family/service';
import { getStoryOwned, softDeleteStory } from '../../../../../server/library/service';
import { deleteStoryAudio } from '../../../../../server/library/audio-service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);
  const story = await getStoryOwned(db, family.id, id);
  if (!story) return jsonError('not_found', 'Сказка не найдена.', 404);
  return jsonOk({
    story: {
      id: story.id,
      client_id: story.clientId,
      title: story.title,
      text: story.text,
      language: story.language,
      age_group: story.ageGroup,
      topic: story.topic,
      hero: story.hero,
      world: story.world,
      created_at: story.createdAt.toISOString(),
    },
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);
  // аудио и связи — немедленно (MASTER §4.4); текст — soft delete (data-retention §2.1)
  await deleteStoryAudio(db, family.id, id);
  const removed = await softDeleteStory(db, family.id, id);
  if (!removed) return jsonError('not_found', 'Сказка не найдена.', 404);
  return jsonOk({ ok: true });
}
