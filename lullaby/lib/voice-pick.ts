// Выбор голоса браузера для языка сказки.
//
// Владелец прислал три скриншота главной страницы (2026-12-23): на его устройстве
// по-английски доступно 4 голоса, по-русски один («Google русский»), а по-украински
// голоса нет ВОВСЕ — и сайт отвечал «на этом устройстве нет голоса, попробуйте другое».
// Для украинской семьи это тупик: сказку вслух не прочитать, хотя русский голос на том
// же устройстве есть, а языки близкие.
//
// Сначала была сделана подмена близким языком (украинский ↔ русский), но владелец
// услышал результат и запретил прямо (2026-12-23): «Не делай чтения украинской сказки
// голосом русский. Это ужасно звучит». Подмена убрана полностью: если голоса для языка
// сказки нет, сайт честно говорит об этом и предлагает открыть текст. Невнятное чтение
// ребёнку перед сном хуже, чем его отсутствие.

export interface BrowserVoiceLike { lang: string; voiceURI: string; name: string }

/** 'ru-RU' → 'ru'. Браузеры отдают теги по-разному, поэтому берём основу. */
export function langBase(tag: string): string {
  return (tag || '').toLowerCase().split(/[-_]/)[0];
}

/** Голоса устройства, подходящие для языка. */
export function voicesForLanguage<T extends BrowserVoiceLike>(voices: T[], lang: string): T[] {
  const base = langBase(lang);
  return voices.filter(v => langBase(v.lang) === base);
}

export interface PickedVoice<T> {
  /** Голос языка сказки. Никогда не подменяется голосом другого языка. */
  voice: T | undefined;
  /** Все голоса самого языка сказки (для списка выбора в интерфейсе). */
  available: T[];
}

/**
 * Подбирает голос для языка сказки. Только родной язык, с учётом выбора родителя.
 * Чужой голос не подставляется никогда — на этом настоял владелец.
 */
export function pickBrowserVoice<T extends BrowserVoiceLike>(voices: T[], lang: string, selectedURI?: string): PickedVoice<T> {
  const available = voicesForLanguage(voices, lang);
  return { voice: available.find(v => v.voiceURI === selectedURI) || available[0], available };
}
