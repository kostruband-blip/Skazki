// Чистые помощники облачной библиотеки (ЭТАП 6, аудио/UX).
// Только детерминированная логика — без DOM, сети и БД: используются UI кабинета,
// кнопкой «Сохранить в кабинет» и покрываются unit-тестами.
import type { Story } from './types';

export type AudioAssetBrief = {
  id: string;
  voice: string;
  language: string;
  speed: number;
  duration: number | null;
  format: string;
  file_size: number;
  checksum: string;
};

export type SyncImportStory = {
  client_id: string;
  title: string;
  text: string;
  language: string;
  age_group: string | null;
  topic: string;
  hero: string | null;
  world: string | null;
  created_at: string | null;
};

export type SyncImportPayload = {
  stories: SyncImportStory[];
  positions?: Array<{ client_id: string; position_sec: number; finished: boolean }>;
};

/** «m:ss» — как в демо-плеере App.tsx. */
export function formatTime(sec: number): string {
  const s = Number.isFinite(sec) && sec > 0 ? sec : 0;
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/**
 * Скорость OpenAI TTS для озвучки. Параметры голоса финальны (утверждены
 * владельцем) и совпадают с платным путём демо-плеера (App.tsx):
 * en → 0.68, остальные → 0.85. Не менять без решения владельца.
 */
export function ttsSpeedFor(language: string): number {
  return language === 'en' ? 0.68 : 0.85;
}

/** Выбор аудио-версии сказки: сначала совпадение языка, иначе первая доступная. */
export function pickAudioAsset(
  assets: AudioAssetBrief[] | null | undefined,
  language: string,
): AudioAssetBrief | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const match = assets.find((a) => a.language === language);
  return match ?? assets[0] ?? null;
}

/** Позиция ≤ 5 секунд не считается «прогрессом» (совпадает с логикой демо-плеера). */
export function resumeOffset(positionSec: number): number {
  return Number.isFinite(positionSec) && positionSec > 5 ? positionSec : 0;
}

/**
 * Локальная Story → тело POST /api/v1/sync/import (одна сказка + опциональная
 * позиция). client_id = локальный id: повторное сохранение идемпотентно (upsert).
 */
export function toSyncImportPayload(story: Story, positionSec?: number, finished = false): SyncImportPayload {
  const item: SyncImportStory = {
    client_id: story.id,
    title: story.title,
    text: story.text,
    language: story.language || 'ru',
    age_group: story.profile?.age ?? null,
    topic: story.topic || 'kind',
    hero: story.profile?.hero ?? null,
    world: story.world ?? null,
    created_at: story.createdAt || null,
  };
  const payload: SyncImportPayload = { stories: [item] };
  if (typeof positionSec === 'number' && Number.isFinite(positionSec) && positionSec >= 0) {
    payload.positions = [{ client_id: story.id, position_sec: positionSec, finished: finished === true }];
  }
  return payload;
}
