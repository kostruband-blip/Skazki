// server/covers/service.ts — кэш сгенерированных обложек в PostgreSQL.
//
// Зачем в БД, а не в объектном хранилище: на Vercel файловая система эфемерна,
// поэтому LocalObjectStorage там не переживает запрос; PostgreSQL уже настроен,
// резервируется (scripts/db-backup.sh) и не требует платных сервисов.
//
// Приватность: обложки не содержат детских и персональных данных (ключ — sha256
// промпта из значений каталога). Доступ по неугадываемому ключу, публичной галереи нет.
import type { Pool } from 'pg';
import { COVER_MAX_BYTES, COVER_CONTENT_TYPES } from '../../lib/cover-provider';

export type StoredCover = { contentType: string; data: Buffer };

export const DEFAULT_MAX_STORED_COVERS = 200;

/** Предел хранимых обложек (IMAGE_GEN_MAX_STORED, по умолчанию 200 ≈ 20–60 МБ). */
export function coverMaxStored(env: Record<string, string | undefined> = process.env): number {
  const n = env.IMAGE_GEN_MAX_STORED && Number.isFinite(Number(env.IMAGE_GEN_MAX_STORED)) ? Math.floor(Number(env.IMAGE_GEN_MAX_STORED)) : DEFAULT_MAX_STORED_COVERS;
  return n > 0 ? Math.min(n, 2000) : DEFAULT_MAX_STORED_COVERS;
}

type Queryable = Pick<Pool, 'query'>;

/** Отдаёт обложку из кэша и отмечает использование (для вытеснения старых). */
export async function findCover(db: Queryable, key: string): Promise<StoredCover | null> {
  const { rows } = await db.query(
    `UPDATE cover_images SET hits = hits + 1, last_used_at = now() WHERE key = $1 RETURNING content_type, data`,
    [key],
  );
  if (!rows.length) return null;
  return { contentType: String(rows[0].content_type), data: rows[0].data as Buffer };
}

export async function coverExists(db: Queryable, key: string): Promise<boolean> {
  const { rows } = await db.query(`SELECT 1 FROM cover_images WHERE key = $1`, [key]);
  return rows.length > 0;
}

/**
 * Сохраняет обложку и вытесняет самые давние сверх лимита (LRU по last_used_at).
 * Повторная запись того же ключа не создаёт дубликата (PRIMARY KEY по key).
 */
export async function saveCover(
  db: Queryable,
  key: string,
  data: Uint8Array,
  contentType: string,
  maxStored: number = coverMaxStored(),
): Promise<{ stored: boolean; evicted: number }> {
  const bytes = Buffer.from(data);
  if (bytes.byteLength === 0 || bytes.byteLength > COVER_MAX_BYTES) return { stored: false, evicted: 0 };
  if (!COVER_CONTENT_TYPES.includes(contentType)) return { stored: false, evicted: 0 };
  await db.query(
    `INSERT INTO cover_images (key, content_type, data, size) VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET last_used_at = now()`,
    [key, contentType, bytes, bytes.byteLength],
  );
  const { rowCount } = await db.query(
    `DELETE FROM cover_images WHERE key IN (
       SELECT key FROM cover_images ORDER BY last_used_at DESC, created_at DESC OFFSET $1
     )`,
    [maxStored],
  );
  return { stored: true, evicted: rowCount ?? 0 };
}

export async function countCovers(db: Queryable): Promise<number> {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM cover_images`);
  return Number(rows[0]?.n ?? 0);
}

/** Очистка для ретенции/обслуживания: удаляет обложки, не использованные N дней. */
export async function purgeOldCovers(db: Queryable, days: number): Promise<number> {
  const d = Number.isFinite(days) && days > 0 ? Math.floor(days) : 180;
  const { rowCount } = await db.query(`DELETE FROM cover_images WHERE last_used_at < now() - ($1 || ' days')::interval`, [String(d)]);
  return rowCount ?? 0;
}
