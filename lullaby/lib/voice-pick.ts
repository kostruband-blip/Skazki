// Выбор голоса браузера для языка сказки.
//
// Владелец прислал три скриншота главной страницы (2026-12-23): на его устройстве
// по-английски доступно 4 голоса, по-русски один («Google русский»), а по-украински
// голоса нет ВОВСЕ — и сайт отвечал «на этом устройстве нет голоса, попробуйте другое».
// Для украинской семьи это тупик: сказку вслух не прочитать, хотя русский голос на том
// же устройстве есть, а языки близкие.
//
// Поэтому: если голоса для языка сказки нет, берём голос близкого языка (украинский ↔
// русский) и ЧЕСТНО предупреждаем, что произношение будет отличаться. Тишина хуже
// акцента, но и делать вид, что всё хорошо, нельзя.

/** Близкие языки, голос которых допустим как запасной. */
export const VOICE_LANG_FALLBACK: Record<string, string[]> = { uk: ['ru'], ru: ['uk'] };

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
  /** Чем будем читать: точным голосом или запасным. */
  voice: T | undefined;
  /** Все голоса самого языка сказки (для списка выбора в интерфейсе). */
  available: T[];
  /** null — голос родной; иначе код языка, чей голос взят взамен ('ru' для украинского). */
  fallbackLang: string | null;
}

/**
 * Подбирает голос для языка сказки.
 * Сначала — родной язык (с учётом выбора родителя), затем — близкий язык.
 */
export function pickBrowserVoice<T extends BrowserVoiceLike>(voices: T[], lang: string, selectedURI?: string): PickedVoice<T> {
  const available = voicesForLanguage(voices, lang);
  const exact = available.find(v => v.voiceURI === selectedURI) || available[0];
  if (exact) return { voice: exact, available, fallbackLang: null };
  for (const candidate of VOICE_LANG_FALLBACK[langBase(lang)] || []) {
    const spare = voicesForLanguage(voices, candidate);
    if (spare.length) return { voice: spare[0], available, fallbackLang: langBase(candidate) };
  }
  return { voice: undefined, available, fallbackLang: null };
}
