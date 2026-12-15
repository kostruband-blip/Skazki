// server/library/service.ts — облачная библиотека и синхронизация (PR-05, MASTER §4.1).
// Стратегия конфликтов: upsert по (family_id, client_id) — повторный импорт НИКОГДА
// не теряет и не дублирует сказки; обновляются только поля, переданные клиентом.
// Все функции принимают familyId ИЗ СЕССИИ (authorize в роутах) — клиентский
// family_id игнорируется.
import type { Pool } from 'pg';

export interface StorySyncInput {
  clientId: string;
  title: string;
  text: string;
  language: string;
  ageGroup?: string | null;
  topic: string;
  hero?: string | null;
  world?: string | null;
  continuationOfClientId?: string | null;
  createdAt?: string | null;
}

export interface StoryRow {
  id: string;
  clientId: string | null;
  title: string;
  text: string;
  language: string;
  ageGroup: string | null;
  topic: string;
  hero: string | null;
  world: string | null;
  continuationOf: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}

function toStory(row: Record<string, unknown>): StoryRow {
  return {
    id: String(row.id),
    clientId: (row.client_id as string | null) ?? null,
    title: String(row.title),
    text: String(row.text),
    language: String(row.language),
    ageGroup: (row.age_group as string | null) ?? null,
    topic: String(row.topic),
    hero: (row.hero as string | null) ?? null,
    world: (row.world as string | null) ?? null,
    continuationOf: (row.continuation_of as string | null) ?? null,
    deletedAt: (row.deleted_at as Date | null) ?? null,
    createdAt: row.created_at as Date,
  };
}

const MAX_TITLE = 160;
const MAX_TEXT = 20000; // синхронизируемый текст сказки (STORY_MAX_TEXT=5600 + запас)

export function validateStoryInput(input: StorySyncInput): string | null {
  if (!input.clientId || input.clientId.length > 64) return 'Некорректный client_id.';
  if (!input.title || input.title.length > MAX_TITLE) return 'Заголовок: 1–160 символов.';
  if (!input.text || input.text.length > MAX_TEXT) return 'Текст: 1–20000 символов.';
  if (!['ru', 'uk', 'en'].includes(input.language)) return 'Недопустимый язык.';
  return null;
}

/**
 * Идемпотентный импорт сказки: ON CONFLICT (family_id, client_id) → UPDATE
 * (обновляются только непустые поля). Возвращает id и флаг created.
 */
export async function upsertStory(
  db: Pool,
  familyId: string,
  input: StorySyncInput,
): Promise<{ id: string; created: boolean }> {
  const { rows } = await db.query(
    `INSERT INTO stories (client_id, family_id, title, text, language, age_group, topic, hero, world, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, now()))
     ON CONFLICT (family_id, client_id) DO UPDATE SET
       title = EXCLUDED.title,
       text = EXCLUDED.text,
       language = EXCLUDED.language,
       age_group = COALESCE(EXCLUDED.age_group, stories.age_group),
       topic = EXCLUDED.topic,
       hero = COALESCE(EXCLUDED.hero, stories.hero),
       world = COALESCE(EXCLUDED.world, stories.world),
       updated_at = now()
     RETURNING id, (xmax = 0) AS inserted`,
    [
      input.clientId, familyId, input.title.slice(0, MAX_TITLE), input.text,
      input.language, input.ageGroup ?? null, input.topic,
      input.hero ?? null, input.world ?? null, input.createdAt ?? null,
    ],
  );
  return { id: rows[0].id as string, created: Boolean(rows[0].inserted) };
}

export async function listStories(db: Pool, familyId: string, limit = 50): Promise<StoryRow[]> {
  const { rows } = await db.query(
    `SELECT * FROM stories WHERE family_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT $2`,
    [familyId, Math.min(limit, 100)],
  );
  return rows.map(toStory);
}

/** Сказка с проверкой принадлежности (UUID — не capability). */
export async function getStoryOwned(db: Pool, familyId: string, storyId: string): Promise<StoryRow | null> {
  const { rows } = await db.query(
    `SELECT * FROM stories WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL`,
    [storyId, familyId],
  );
  return rows.length ? toStory(rows[0]) : null;
}

/** Мягкое удаление: пометка + немедленное удаление связей и аудио (data-retention §2.1). */
export async function softDeleteStory(db: Pool, familyId: string, storyId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE stories SET deleted_at = COALESCE(deleted_at, now()), updated_at = now()
     WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL`,
    [storyId, familyId],
  );
  if (!rowCount) return false;
  await db.query(`DELETE FROM favorites WHERE story_id = $1`, [storyId]);
  await db.query(`DELETE FROM series_episodes WHERE story_id = $1`, [storyId]);
  await db.query(`DELETE FROM playback_position WHERE story_id = $1`, [storyId]);
  return true;
}

// --- позиция прослушивания (§4.1: синхронизация последней позиции) ---

export async function upsertPosition(
  db: Pool,
  familyId: string,
  storyId: string,
  positionSec: number,
  finished: boolean,
): Promise<boolean> {
  if (!Number.isFinite(positionSec) || positionSec < 0 || positionSec > 86400) return false;
  // сначала принадлежность сказки семье
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return false;
  await db.query(
    `INSERT INTO playback_position (story_id, family_id, position_sec, finished, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (story_id) DO UPDATE SET position_sec = EXCLUDED.position_sec,
       finished = EXCLUDED.finished, updated_at = now()`,
    [storyId, familyId, Math.floor(positionSec), finished],
  );
  return true;
}

export async function getPosition(db: Pool, familyId: string, storyId: string): Promise<{ positionSec: number; finished: boolean } | null> {
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return null;
  const { rows } = await db.query(`SELECT position_sec, finished FROM playback_position WHERE story_id = $1`, [storyId]);
  return rows.length
    ? { positionSec: Number(rows[0].position_sec), finished: Boolean(rows[0].finished) }
    : { positionSec: 0, finished: false };
}

// --- избранное (§4.1) ---

export async function toggleFavorite(db: Pool, familyId: string, childProfileId: string | null, storyId: string): Promise<'added' | 'removed' | null> {
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return null;
  // профиль (если указан) должен принадлежать семье
  if (childProfileId) {
    const { rows } = await db.query(`SELECT 1 FROM child_profiles WHERE id = $1 AND family_id = $2`, [childProfileId, familyId]);
    if (!rows.length) return null;
  }
  // без профиля — используем NULL-совместимый вариант: избранное семьи хранится
  // на "нулевом" профиле (child_profile_id NOT NULL в схеме) → заводим служебный профиль?
  // Нет: избранное привязывается к профилю; для семейного избранного без профиля —
  // отдельная логика не требуется (UI выбирает активный профиль).
  if (!childProfileId) return null;
  const { rows } = await db.query(
    `DELETE FROM favorites WHERE family_id = $1 AND child_profile_id = $2 AND story_id = $3 RETURNING id`,
    [familyId, childProfileId, storyId],
  );
  if (rows.length) return 'removed';
  await db.query(
    `INSERT INTO favorites (family_id, child_profile_id, story_id) VALUES ($1, $2, $3)
     ON CONFLICT (family_id, child_profile_id, story_id) DO NOTHING`,
    [familyId, childProfileId, storyId],
  );
  return 'added';
}

export async function listFavorites(db: Pool, familyId: string, childProfileId: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT story_id FROM favorites WHERE family_id = $1 AND child_profile_id = $2`,
    [familyId, childProfileId],
  );
  return rows.map((r) => String(r.story_id));
}
