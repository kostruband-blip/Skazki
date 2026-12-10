import {describe,expect,it} from 'vitest';
import {t} from '@/data/i18n';

describe('localized interface badges',()=>{
  it('keeps technical labels in the selected language',()=>{
    expect(t('ru','storyRoute')).toBe('МАРШРУТ СКАЗКИ');
    expect(t('ru','yourTurn')).toBe('ТВОЙ ХОД');
    expect(t('ru','trophyEyebrow')).toBe('02 / КОЛЛЕКЦИЯ');
    expect(t('ru','archiveEyebrow')).toBe('03 / АРХИВ');
    expect(t('ru','liveBadge')).toBe('В ЭФИРЕ');

    expect(t('uk','storyRoute')).toBe('МАРШРУТ ПРИГОДИ');
    expect(t('uk','yourTurn')).toBe('ТВІЙ ХІД');
    expect(t('uk','trophyEyebrow')).toBe('02 / КОЛЕКЦІЯ');
    expect(t('uk','archiveEyebrow')).toBe('03 / АРХІВ');
    expect(t('uk','liveBadge')).toBe('НАЖИВО');

    expect(t('en','storyRoute')).toBe('STORY ROUTE');
    expect(t('en','yourTurn')).toBe('YOUR TURN');
    expect(t('en','trophyEyebrow')).toBe('02 / COLLECTION');
    expect(t('en','archiveEyebrow')).toBe('03 / JOURNAL');
    expect(t('en','liveBadge')).toBe('LIVE');
  });
});
