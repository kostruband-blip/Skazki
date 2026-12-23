// Обложки миров (иллюстрации) — готовые локальные заготовки, генератора картинок нет.
// Каждый мир из каталога обязан иметь файл в public/worlds/, иначе в карточке
// библиотеки и в плеере появлялся «пустой» слот вместо картинки.
export const worldCoverIds = ['forest', 'space', 'sea', 'dinos', 'kingdom', 'animals', 'meadow', 'winter'] as const;
export type WorldCoverId = (typeof worldCoverIds)[number];

/** Обложка-заглушка: используется, если мир неизвестен или не выбран. */
export const FALLBACK_COVER = '/moon-garden.jpg';

/** Путь к обложке мира; для неизвестного мира — заглушка, а не битая ссылка. */
export function worldCover(world?: string | null): string {
  return world && (worldCoverIds as readonly string[]).includes(world) ? `/worlds/${world}.jpg` : FALLBACK_COVER;
}
