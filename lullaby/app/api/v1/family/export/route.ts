// GET /api/v1/family/export — экспорт данных семьи (ЭТАП 11, data-retention §3, MASTER §11).
// Полный JSON-пакет для родителя: профили, сказки, аудио-метаданные, избранное, позиции,
// согласия, подписка. БЕЗ секретов: пароли/сессии/токены не включаются.
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily } from '../../../../../server/family/service';
import { listConsents, CURRENT_POLICY_VERSION } from '../../../../../server/privacy/consents';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, auth.parentId);

  const [parent, children, stories, audio, favorites, positions, subscription] = await Promise.all([
    db.query(`SELECT email, email_verified_at, created_at FROM parent_accounts WHERE id = $1`, [auth.parentId]),
    db.query(
      `SELECT id, display_name, age_group, preferred_language, preferred_hero, preferred_world, created_at
       FROM child_profiles WHERE family_id = $1`,
      [family.id],
    ),
    db.query(
      `SELECT id, client_id, title, text, language, age_group, topic, hero, world, created_at
       FROM stories WHERE family_id = $1 AND deleted_at IS NULL`,
      [family.id],
    ),
    db.query(
      `SELECT a.id, a.story_id, a.voice, a.language, a.speed, a.duration, a.format, a.file_size, a.checksum, a.created_at
       FROM audio_assets a JOIN stories s ON s.id = a.story_id
       WHERE s.family_id = $1 AND s.deleted_at IS NULL`,
      [family.id],
    ),
    db.query(`SELECT story_id, child_profile_id, created_at FROM favorites WHERE family_id = $1`, [family.id]),
    db.query(
      `SELECT story_id, position_sec, finished, updated_at FROM playback_position WHERE family_id = $1`,
      [family.id],
    ),
    db.query(
      `SELECT provider, plan, status, current_period_end, cancel_at_period_end
       FROM subscriptions WHERE family_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [family.id],
    ),
  ]);

  const consents = await listConsents(db, family.id);
  const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

  return jsonOk({
    exported_at: new Date().toISOString(),
    policy_version: CURRENT_POLICY_VERSION,
    parent: parent.rows.length
      ? {
          email: String(parent.rows[0].email),
          email_verified: parent.rows[0].email_verified_at != null,
          created_at: iso(parent.rows[0].created_at),
        }
      : null,
    child_profiles: children.rows.map((r) => ({
      id: String(r.id),
      display_name: r.display_name == null ? null : String(r.display_name),
      age_group: String(r.age_group),
      preferred_language: String(r.preferred_language),
      preferred_hero: r.preferred_hero == null ? null : String(r.preferred_hero),
      preferred_world: r.preferred_world == null ? null : String(r.preferred_world),
      created_at: iso(r.created_at),
    })),
    stories: stories.rows.map((r) => ({
      id: String(r.id),
      client_id: r.client_id == null ? null : String(r.client_id),
      title: String(r.title),
      text: String(r.text),
      language: String(r.language),
      age_group: r.age_group == null ? null : String(r.age_group),
      topic: String(r.topic),
      hero: r.hero == null ? null : String(r.hero),
      world: r.world == null ? null : String(r.world),
      created_at: iso(r.created_at),
    })),
    audio_assets: audio.rows.map((r) => ({
      id: String(r.id),
      story_id: String(r.story_id),
      voice: String(r.voice),
      language: String(r.language),
      speed: Number(r.speed),
      duration: r.duration == null ? null : Number(r.duration),
      format: String(r.format),
      file_size: r.file_size == null ? null : Number(r.file_size),
      checksum: String(r.checksum),
      // доступ к файлу — авторизованный endpoint /api/v1/stories/:id/audio/:assetId
      audio_url: `/api/v1/stories/${String(r.story_id)}/audio/${String(r.id)}`,
      created_at: iso(r.created_at),
    })),
    favorites: favorites.rows.map((r) => ({
      story_id: String(r.story_id),
      child_profile_id: r.child_profile_id == null ? null : String(r.child_profile_id),
      created_at: iso(r.created_at),
    })),
    playback_positions: positions.rows.map((r) => ({
      story_id: String(r.story_id),
      position_sec: Number(r.position_sec),
      finished: Boolean(r.finished),
      updated_at: iso(r.updated_at),
    })),
    consents,
    subscription: subscription.rows.length
      ? {
          provider: String(subscription.rows[0].provider),
          plan: String(subscription.rows[0].plan),
          status: String(subscription.rows[0].status),
          current_period_end: iso(subscription.rows[0].current_period_end),
          cancel_at_period_end: Boolean(subscription.rows[0].cancel_at_period_end),
        }
      : null,
  });
}
