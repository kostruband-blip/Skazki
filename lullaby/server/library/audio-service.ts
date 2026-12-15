// server/library/audio-service.ts — аудио в объектном хранилище (PR-05, MASTER §4.2–4.3).
// Приватно; доступ только после authorize (семья-владелец сказки); идентичность
// озвучки по params_hash(текст+голос+скорость+модель+версия) — повторное использование
// без повторной генерации; общий кэш и персональное аудио РАЗДЕЛЕНЫ (личный ключ
// не раскрывает содержимое другой семье).
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { getObjectStorage, newObjectKey } from '../storage/object-storage';
import { getStoryOwned } from './service';

export const MAX_AUDIO_BYTES = 32 * 1024 * 1024; // контроль размера (MASTER §4.2)
export const AUDIO_CONTENT_TYPE = 'audio/mpeg';

export interface AudioAssetRow {
  id: string;
  storyId: string;
  storageKey: string;
  voice: string;
  language: string;
  speed: string;
  duration: number | null;
  format: string;
  fileSize: number | null;
  checksum: string;
  paramsHash: string;
}

function toAsset(row: Record<string, unknown>): AudioAssetRow {
  return {
    id: String(row.id),
    storyId: String(row.story_id),
    storageKey: String(row.storage_key),
    voice: String(row.voice),
    language: String(row.language),
    speed: String(row.speed),
    duration: (row.duration as number | null) ?? null,
    format: String(row.format),
    fileSize: (row.file_size as number | null) ?? null,
    checksum: String(row.checksum),
    paramsHash: String(row.params_hash),
  };
}

/** Идентичность озвучки (MASTER §4.3): текст+голос+скорость+модель+версия параметров. */
export function audioParamsHash(text: string, voice: string, speed: number, model: string, version: string): string {
  return createHash('sha256').update([text, voice, String(speed), model, version].join('\u0000')).digest('hex');
}

/**
 * Сохранение готового аудио (от клиента или TTS-пайплайна) с проверками:
 * тип, размер, непустота. Повторное сохранение тех же параметров → существующий
 * ассет (без дублей: UNIQUE(story_id, params_hash)).
 */
export async function saveAudio(
  db: Pool,
  familyId: string,
  storyId: string,
  data: Buffer,
  opts: { voice: string; language: string; speed: number; duration?: number | null; model?: string; paramsVersion?: string },
): Promise<{ asset: AudioAssetRow; reused: boolean } | { error: string }> {
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return { error: 'not_found' };
  if (!data.length) return { error: 'Пустой аудиофайл.' };
  if (data.length > MAX_AUDIO_BYTES) return { error: 'Файл слишком большой (максимум 32 МБ).' };
  // простая проверка типа по сигнатуре MP3 (ID3 или frame sync)
  const isMp3 = data.length > 3 && (data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33 || data[0] === 0xff && (data[1] & 0xe0) === 0xe0);
  if (!isMp3) return { error: 'Ожидается MP3-файл.' };

  const paramsHash = audioParamsHash(story.text, opts.voice, opts.speed, opts.model ?? 'tts-1', opts.paramsVersion ?? 'v1');
  const existing = await db.query(
    `SELECT * FROM audio_assets WHERE story_id = $1 AND params_hash = $2`,
    [storyId, paramsHash],
  );
  if (existing.rows.length) return { asset: toAsset(existing.rows[0]), reused: true };

  const key = newObjectKey(`audio/${storyId}`, 'mp3');
  const stored = await getObjectStorage().put(key, data, AUDIO_CONTENT_TYPE);
  const { rows } = await db.query(
    `INSERT INTO audio_assets (story_id, storage_key, voice, language, speed, duration, format, file_size, checksum, params_hash)
     VALUES ($1, $2, $3, $4, $5, $6, 'mp3', $7, $8, $9)
     ON CONFLICT (story_id, params_hash) DO NOTHING
     RETURNING *`,
    [storyId, key, opts.voice, opts.language, opts.speed, opts.duration ?? null, stored.size, stored.checksum, paramsHash],
  );
  if (!rows.length) {
    // параллельная вставка с тем же params_hash — используем существующую
    const again = await db.query(`SELECT * FROM audio_assets WHERE story_id = $1 AND params_hash = $2`, [storyId, paramsHash]);
    await getObjectStorage().delete(key);
    return { asset: toAsset(again.rows[0]), reused: true };
  }
  return { asset: toAsset(rows[0]), reused: false };
}

/**
 * Получение аудио: ТОЛЬКО после проверки принадлежности сказки семье.
 * Возвращает буфер + метаданные; «подписанные URL» при S3-провайдере — тот же
 * контур authorize (здесь — поток через авторизованный роут).
 */
export async function getAudio(
  db: Pool,
  familyId: string,
  storyId: string,
  assetId: string,
): Promise<{ asset: AudioAssetRow; data: Buffer } | null> {
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return null;
  const { rows } = await db.query(
    `SELECT * FROM audio_assets WHERE id = $1 AND story_id = $2`,
    [assetId, storyId],
  );
  if (!rows.length) return null;
  const asset = toAsset(rows[0]);
  const data = await getObjectStorage().get(asset.storageKey);
  if (!data) return null;
  return { asset, data };
}

export async function listAudio(db: Pool, familyId: string, storyId: string): Promise<AudioAssetRow[]> {
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return [];
  const { rows } = await db.query(`SELECT * FROM audio_assets WHERE story_id = $1 ORDER BY created_at`, [storyId]);
  return rows.map(toAsset);
}

/** Удаление аудио сказки (объекты + записи) — политика удаления (MASTER §4.4). */
export async function deleteStoryAudio(db: Pool, familyId: string, storyId: string): Promise<number> {
  const story = await getStoryOwned(db, familyId, storyId);
  if (!story) return 0;
  const { rows } = await db.query(`SELECT storage_key FROM audio_assets WHERE story_id = $1`, [storyId]);
  const storage = getObjectStorage();
  for (const r of rows) await storage.delete(String(r.storage_key));
  const { rowCount } = await db.query(`DELETE FROM audio_assets WHERE story_id = $1`, [storyId]);
  return rowCount ?? 0;
}
