// Продуктовая аналитика (ЭТАП 9, MASTER §9.1–9.2). Приватность — конструктивно:
// события НЕ содержат идентификаторов (семья/аккаунт/ребёнок) и свободного текста —
// только коды каталога; всё остальное считается агрегатами из основных таблиц.
// Детские данные в аналитику не попадают (MASTER §11: минимизация).
import type { Pool } from 'pg';
import { topics } from '../../lib/types';

export const ANALYTICS_EVENTS = [
  'story_saved_cloud',   // сказка сохранена в кабинет (CloudSaveButton)
  'audio_played',        // воспроизведение облачного аудио (AccountLibrary)
  'voice_created',       // озвучка сказки (AccountLibrary)
  'checkout_started',    // переход к оплате (BillingPanel)
  'premium_cta',         // интерес к Premium
] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

export const ANALYTICS_LANGS = ['ru', 'uk', 'en'] as const;

const MAX_BATCH = 20;
const TOPIC_IDS: ReadonlySet<string> = new Set(topics.map((t) => t.id));

export interface AnalyticsInput {
  event: AnalyticsEvent;
  lang: string | null;
  topic: string | null;
}

export type ValidateResult = { ok: true; value: AnalyticsInput } | { ok: false; error: string };

/** Строгая валидация: только каталоги, любые лишние/свободные поля отбрасываются. */
export function validateAnalyticsInput(raw: unknown): ValidateResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Событие должно быть объектом.' };
  const r = raw as Record<string, unknown>;
  const event = typeof r.event === 'string' ? r.event.trim() : '';
  if (!(ANALYTICS_EVENTS as readonly string[]).includes(event)) {
    return { ok: false, error: 'Неизвестное событие аналитики.' };
  }
  let lang: string | null = null;
  if (r.lang != null) {
    const l = String(r.lang).trim();
    if (!(ANALYTICS_LANGS as readonly string[]).includes(l)) return { ok: false, error: 'Неизвестный язык.' };
    lang = l;
  }
  let topic: string | null = null;
  if (r.topic != null) {
    const tp = String(r.topic).trim();
    if (!TOPIC_IDS.has(tp)) return { ok: false, error: 'Неизвестная тема.' };
    topic = tp;
  }
  return { ok: true, value: { event: event as AnalyticsEvent, lang, topic } };
}

export function validateAnalyticsBatch(raw: unknown): { ok: true; values: AnalyticsInput[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'Ожидается непустой список событий.' };
  if (raw.length > MAX_BATCH) return { ok: false, error: `Не больше ${MAX_BATCH} событий за раз.` };
  const values: AnalyticsInput[] = [];
  for (const item of raw) {
    const v = validateAnalyticsInput(item);
    if (!v.ok) return v;
    values.push(v.value);
  }
  return { ok: true, values };
}

/** Пакетная запись событий (без идентификаторов). */
export async function recordAnalytics(db: Pool, values: AnalyticsInput[]): Promise<number> {
  if (!values.length) return 0;
  const params: unknown[] = [];
  const tuples = values.map((v, i) => {
    params.push(v.event, v.lang, v.topic);
    return `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`;
  });
  await db.query(
    `INSERT INTO analytics_events (event, lang, topic) VALUES ${tuples.join(', ')}`,
    params,
  );
  return values.length;
}
