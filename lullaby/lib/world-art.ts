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

// --- обложка, сгенерированная бесплатным генератором изображений -------------------
// Клиенту нельзя доверять (localStorage правится руками), поэтому принимается
// ТОЛЬКО наш собственный относительный путь вида /api/cover/<32 hex>. Любой другой
// адрес (внешний, javascript:, data:) отбрасывается — остаётся готовая обложка мира.
const GENERATED_COVER = /^\/api\/cover\/[0-9a-f]{32}$/;

export function safeGeneratedCover(url?: string | null): string | null {
  return typeof url === 'string' && GENERATED_COVER.test(url) ? url : null;
}

/** Обложка сказки: сгенерированная (если есть и она валидна), иначе обложка мира. */
export function storyCover(story: { coverUrl?: string | null; world?: string | null }): string {
  return safeGeneratedCover(story.coverUrl) || worldCover(story.world);
}
