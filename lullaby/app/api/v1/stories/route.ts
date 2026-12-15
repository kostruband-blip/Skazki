// GET /api/v1/stories — список сказок семьи (PR-05, api-contracts.md §4).
import { getAuthContext } from '../../../../server/auth/context';
import { ensureFamily } from '../../../../server/family/service';
import { listStories } from '../../../../server/library/service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, ctx.parentId);
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get('limit') ?? 50);
  const stories = await listStories(db, family.id, limit);
  return jsonOk({
    stories: stories.map((s) => ({
      id: s.id,
      client_id: s.clientId,
      title: s.title,
      language: s.language,
      age_group: s.ageGroup,
      topic: s.topic,
      hero: s.hero,
      world: s.world,
      created_at: s.createdAt.toISOString(),
    })),
  });
}
