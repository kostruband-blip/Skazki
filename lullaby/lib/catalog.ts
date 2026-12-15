// F-01: фильтры каталога. Возраст: '2-3' | '4-5' | '6-8' | не указан.
// Записи без возраста НЕ считаются подходящими под выбранный фильтр —
// они показываются отдельной группой «Возраст не указан».
// Фаза 3 (§5/§5.2): категории СЧИТАЮТСЯ из каталога (categoryCounts), фильтры
// мира и длительности — по данным сказок (без выдуманных меток).
import type { Topic, Age } from './types';

export const moodTopics: Record<string, Topic[] | null> = {
  bedtime: ['sleep', 'habits', 'kind'],
  kind: ['kind', 'sibling', 'friends'],
  brave: ['dark', 'doctor', 'mistakes'],
  adventure: ['kindergarten', 'friends', 'mistakes'],
  animals: null,
  special: ['sibling', 'emotions'],
};

export function matchFilter(topic: Topic, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter.startsWith('mood:')) {
    const list = moodTopics[filter.slice(5)];
    return list ? list.includes(topic) : true;
  }
  return topic === filter;
}

// Длительность готовой сказки — ИЗ ДАННЫХ (длина текста): короткая <1000,
// средняя 1000–1399, длинная ≥1400 символов (фактический диапазон каталога 614–1641).
export type LengthBucket = 'short' | 'medium' | 'long';
export function lengthBucketOf(text: string): LengthBucket {
  const n = typeof text === 'string' ? text.length : 0;
  return n < 1000 ? 'short' : n < 1400 ? 'medium' : 'long';
}

export type CatalogItemLike = {
  id: string;
  topic: Topic;
  age?: Age;
  text?: string;
  world?: string;
};

export function filterCatalog<T extends CatalogItemLike>(
  items: T[],
  topicFilter: string,
  ageFilter: string,
  worldFilter: string = 'all',
  lengthFilter: string = 'all',
): { main: T[]; unknownAge: T[] } {
  const byTopic = items.filter((item) => matchFilter(item.topic, topicFilter));
  const byWorld = worldFilter === 'all'
    ? byTopic
    : byTopic.filter((item) => item.world === worldFilter);
  const byLength = lengthFilter === 'all'
    ? byWorld
    : byWorld.filter((item) => lengthBucketOf(item.text || '') === lengthFilter);
  if (ageFilter === 'all') return { main: byLength, unknownAge: [] };
  return {
    main: byLength.filter((item) => item.age === ageFilter),
    unknownAge: byLength.filter((item) => !item.age),
  };
}

// §5: категории каталога СЧИТАЮТСЯ из данных — счётчики сказок по темам и мирам.
export function categoryCounts(items: CatalogItemLike[]): {
  topics: Record<string, number>;
  worlds: Record<string, number>;
} {
  const topics: Record<string, number> = {};
  const worlds: Record<string, number> = {};
  for (const item of items) {
    topics[item.topic] = (topics[item.topic] || 0) + 1;
    if (item.world) worlds[item.world] = (worlds[item.world] || 0) + 1;
  }
  return { topics, worlds };
}

// §4.2 «Выберите сказку»: популярные карточки на главной — из данных каталога,
// по одной сказке на тему (детерминированно, без случайности).
export function popularPicks<T extends CatalogItemLike>(items: T[], count = 4): T[] {
  const seen = new Set<string>();
  const picks: T[] = [];
  for (const item of items) {
    if (seen.has(item.topic)) continue;
    seen.add(item.topic);
    picks.push(item);
    if (picks.length >= count) break;
  }
  return picks;
}
