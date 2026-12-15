// POST /api/v1/sync/import — импорт локальных данных (PR-05, MASTER §4.1).
// Идемпотентно: повторный импорт НЕ теряет и НЕ дублирует сказки (upsert по
// family_id+client_id). Принимает batch сказок + позиций + избранного.
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily } from '../../../../../server/family/service';
import { upsertStory, validateStoryInput, upsertPosition, toggleFavorite, type StorySyncInput } from '../../../../../server/library/service';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../server/auth/http';

const MAX_BATCH = 200;

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const family = await ensureFamily(db, ctx.parentId);

  const rawStories = Array.isArray(body.stories) ? (body.stories as Record<string, unknown>[]) : [];
  if (rawStories.length > MAX_BATCH) return jsonError('validation', `Не больше ${MAX_BATCH} сказок за раз.`, 400);

  const imported: Array<{ client_id: string; id: string; created: boolean }> = [];
  for (const raw of rawStories) {
    const input: StorySyncInput = {
      clientId: String(raw.client_id ?? ''),
      title: String(raw.title ?? ''),
      text: String(raw.text ?? ''),
      language: String(raw.language ?? 'ru'),
      ageGroup: raw.age_group == null ? null : String(raw.age_group),
      topic: String(raw.topic ?? 'kind'),
      hero: raw.hero == null ? null : String(raw.hero),
      world: raw.world == null ? null : String(raw.world),
      createdAt: raw.created_at == null ? null : String(raw.created_at),
    };
    const err = validateStoryInput(input);
    if (err) return jsonError('validation', `Сказка ${input.clientId || '?'}: ${err}`, 400);
    const res = await upsertStory(db, family.id, input);
    imported.push({ client_id: input.clientId, id: res.id, created: res.created });
  }

  const positions = Array.isArray(body.positions) ? (body.positions as Record<string, unknown>[]) : [];
  let positionsSaved = 0;
  for (const p of positions) {
    const clientId = String(p.client_id ?? '');
    const found = imported.find((i) => i.client_id === clientId);
    if (!found) continue;
    const ok = await upsertPosition(db, family.id, found.id, Number(p.position_sec ?? 0), p.finished === true);
    if (ok) positionsSaved++;
  }

  const favorites = Array.isArray(body.favorites) ? (body.favorites as Record<string, unknown>[]) : [];
  let favoritesSaved = 0;
  for (const f of favorites) {
    const clientId = String(f.client_id ?? '');
    const found = imported.find((i) => i.client_id === clientId);
    if (!found) continue;
    const childId = f.child_profile_id == null ? null : String(f.child_profile_id);
    const r = await toggleFavorite(db, family.id, childId, found.id);
    if (r === 'added') favoritesSaved++;
  }

  return jsonOk({
    ok: true,
    stories: imported,
    positions_saved: positionsSaved,
    favorites_saved: favoritesSaved,
  });
}
