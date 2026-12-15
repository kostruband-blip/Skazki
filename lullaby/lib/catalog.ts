// F-01: фильтры каталога. Возраст: '2-3' | '4-5' | '6-8' | не указан.
// Записи без возраста НЕ считаются подходящими под выбранный фильтр —
// они показываются отдельной группой «Возраст не указан».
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

export type CatalogItemLike = { id: string; topic: Topic; age?: Age };

export function filterCatalog<T extends CatalogItemLike>(
  items: T[],
  topicFilter: string,
  ageFilter: string,
): { main: T[]; unknownAge: T[] } {
  const byTopic = items.filter((item) => matchFilter(item.topic, topicFilter));
  if (ageFilter === 'all') return { main: byTopic, unknownAge: [] };
  return {
    main: byTopic.filter((item) => item.age === ageFilter),
    unknownAge: byTopic.filter((item) => !item.age),
  };
}
