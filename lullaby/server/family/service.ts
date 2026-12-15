// server/family/service.ts — семейная модель (PR-04, MASTER §3.2–3.3).
// ЕДИНЫЙ контур авторизации: каждый доступ к семейным данным проходит authorizeActor —
// сверка family_id ресурса с семьёй актёра из сессии. family_id из тела запроса
// НИКОГДА не принимается как полномочие (клиенту не доверяем).
import type { Pool } from 'pg';

export type FamilyRole = 'owner' | 'parent';

export interface FamilyRow {
  id: string;
  ownerUserId: string;
  subscriptionId: string | null;
}

export interface ChildProfileRow {
  id: string;
  familyId: string;
  displayName: string | null;
  ageGroup: string;
  preferredLanguage: string;
  preferredVoice: string | null;
  preferredHero: string | null;
  preferredWorld: string | null;
  adventureProgress: Record<string, unknown>;
}

const AGE_GROUPS = new Set(['2-3', '4-5', '6-8']);
const LANGUAGES = new Set(['ru', 'uk', 'en']);

function toChild(row: Record<string, unknown>): ChildProfileRow {
  return {
    id: String(row.id),
    familyId: String(row.family_id),
    displayName: (row.display_name as string | null) ?? null,
    ageGroup: String(row.age_group),
    preferredLanguage: String(row.preferred_language),
    preferredVoice: (row.preferred_voice as string | null) ?? null,
    preferredHero: (row.preferred_hero as string | null) ?? null,
    preferredWorld: (row.preferred_world as string | null) ?? null,
    adventureProgress: (row.adventure_progress as Record<string, unknown>) ?? {},
  };
}

/** Семьи актёра (родителя). Регистрация создаёт семью автоматически — минимум шагов. */
export async function getFamiliesByParent(db: Pool, parentId: string): Promise<FamilyRow[]> {
  const { rows } = await db.query(
    `SELECT f.id, f.owner_user_id, f.subscription_id
     FROM families f JOIN family_members m ON m.family_id = f.id
     WHERE m.parent_id = $1 ORDER BY f.created_at`,
    [parentId],
  );
  return rows.map((r) => ({ id: String(r.id), ownerUserId: String(r.owner_user_id), subscriptionId: (r.subscription_id as string | null) ?? null }));
}

export async function createFamily(db: Pool, parentId: string): Promise<FamilyRow> {
  const { rows } = await db.query(
    `INSERT INTO families (owner_user_id) VALUES ($1) RETURNING id, owner_user_id, subscription_id`,
    [parentId],
  );
  await db.query(
    `INSERT INTO family_members (family_id, parent_id, role) VALUES ($1, $2, 'owner')`,
    [rows[0].id, parentId],
  );
  return { id: String(rows[0].id), ownerUserId: String(rows[0].owner_user_id), subscriptionId: null };
}

/** Гарантирует наличие семьи у родителя (идемпотентно) — для старых аккаунтов без семьи. */
export async function ensureFamily(db: Pool, parentId: string): Promise<FamilyRow> {
  const families = await getFamiliesByParent(db, parentId);
  if (families.length) return families[0];
  return createFamily(db, parentId);
}

/**
 * ЕДИНАЯ проверка полномочий: принадлежит ли семья актёру.
 * Возвращает true/false; никаких исключений — решение о 403 принимает роут.
 */
export async function authorizeActor(db: Pool, parentId: string, familyId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM family_members WHERE family_id = $1 AND parent_id = $2`,
    [familyId, parentId],
  );
  return rows.length > 0;
}

// --- детские профили (имя необязательно, псевдонимы — MASTER §2.2) ---

export interface ChildInput {
  displayName?: string | null;
  ageGroup: string;
  preferredLanguage?: string;
  preferredVoice?: string | null;
  preferredHero?: string | null;
  preferredWorld?: string | null;
}

export function validateChildInput(input: ChildInput): string | null {
  if (!AGE_GROUPS.has(input.ageGroup)) return 'Недопустимая возрастная группа (2-3, 4-5, 6-8).';
  if (input.preferredLanguage !== undefined && !LANGUAGES.has(input.preferredLanguage)) return 'Недопустимый язык.';
  if (input.displayName != null && (typeof input.displayName !== 'string' || input.displayName.length > 40)) {
    return 'Имя/псевдоним: максимум 40 символов.';
  }
  return null;
}

export async function addChildProfile(db: Pool, familyId: string, input: ChildInput): Promise<ChildProfileRow> {
  const { rows } = await db.query(
    `INSERT INTO child_profiles (family_id, display_name, age_group, preferred_language, preferred_voice, preferred_hero, preferred_world)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [
      familyId,
      input.displayName ?? null,
      input.ageGroup,
      input.preferredLanguage ?? 'ru',
      input.preferredVoice ?? null,
      input.preferredHero ?? null,
      input.preferredWorld ?? null,
    ],
  );
  return toChild(rows[0]);
}

export async function getChildProfiles(db: Pool, familyId: string): Promise<ChildProfileRow[]> {
  const { rows } = await db.query(`SELECT * FROM child_profiles WHERE family_id = $1 ORDER BY created_at`, [familyId]);
  return rows.map(toChild);
}

/**
 * Получение профиля С проверкой принадлежности (UUID — не capability).
 * null — ресурс не найден ИЛИ принадлежит другой семье (без раскрытия различия).
 */
export async function getChildProfileOwned(db: Pool, familyId: string, childId: string): Promise<ChildProfileRow | null> {
  const { rows } = await db.query(`SELECT * FROM child_profiles WHERE id = $1 AND family_id = $2`, [childId, familyId]);
  return rows.length ? toChild(rows[0]) : null;
}

export async function updateChildProfile(db: Pool, familyId: string, childId: string, input: Partial<ChildInput>): Promise<ChildProfileRow | null> {
  const existing = await getChildProfileOwned(db, familyId, childId);
  if (!existing) return null;
  const merged: ChildInput = {
    displayName: input.displayName !== undefined ? input.displayName : existing.displayName,
    ageGroup: input.ageGroup ?? existing.ageGroup,
    preferredLanguage: input.preferredLanguage ?? existing.preferredLanguage,
    preferredVoice: input.preferredVoice !== undefined ? input.preferredVoice : existing.preferredVoice,
    preferredHero: input.preferredHero !== undefined ? input.preferredHero : existing.preferredHero,
    preferredWorld: input.preferredWorld !== undefined ? input.preferredWorld : existing.preferredWorld,
  };
  const err = validateChildInput(merged);
  if (err) throw new Error(err);
  const { rows } = await db.query(
    `UPDATE child_profiles SET display_name=$1, age_group=$2, preferred_language=$3,
       preferred_voice=$4, preferred_hero=$5, preferred_world=$6, updated_at=now()
     WHERE id = $7 AND family_id = $8 RETURNING *`,
    [merged.displayName ?? null, merged.ageGroup, merged.preferredLanguage ?? 'ru',
     merged.preferredVoice ?? null, merged.preferredHero ?? null, merged.preferredWorld ?? null,
     childId, familyId],
  );
  return rows.length ? toChild(rows[0]) : null;
}

/** Удаление профиля: только принадлежащего семье; каскад по данным — на уровне БД. */
export async function deleteChildProfile(db: Pool, familyId: string, childId: string): Promise<boolean> {
  const { rowCount } = await db.query(`DELETE FROM child_profiles WHERE id = $1 AND family_id = $2`, [childId, familyId]);
  return (rowCount ?? 0) > 0;
}
