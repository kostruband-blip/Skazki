// Фиксированная проверенная таблица экстренных номеров (по странам).
// Gemini номера НЕ генерирует — только эти значения из кода.
export const EMERGENCY: Array<{ cc: string; label: Record<string, string>; numbers: string[] }> = [
  { cc: 'ua', label: { ru: 'Украина', uk: 'Україна', en: 'Ukraine' }, numbers: ['112', '101', '103'] },
  { cc: 'eu', label: { ru: 'Европа (единый)', uk: 'Європа (єдиний)', en: 'Europe (single)' }, numbers: ['112'] },
  { cc: 'uk', label: { ru: 'Великобритания', uk: 'Великобританія', en: 'United Kingdom' }, numbers: ['999', '112'] },
  { cc: 'us', label: { ru: 'США', uk: 'США', en: 'United States' }, numbers: ['911'] }
];
