// PR-07: unit-тесты логики тарифов (MASTER §7.2–7.3).
// Правило: лимиты — из расчёта себестоимости (docs/cost-model.md); план определяется
// ТОЛЬКО сервером; клиентские значения не участвуют.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_LIMITS, PREMIUM_PLANS, nextWeekStart, type Plan } from '../server/billing/entitlements';

test('TARIFF: у каждого плана заданы все лимиты (без произвольных пропусков)', () => {
  for (const plan of ['free', 'premium_monthly', 'premium_yearly'] as Plan[]) {
    const l = PLAN_LIMITS[plan];
    assert.ok(l.storiesPerWeek > 0, plan);
    assert.ok(['medium', 'long'].includes(l.maxStoryLength), plan);
    assert.ok(['basic', 'extended'].includes(l.voices), plan);
    assert.ok(l.childProfiles >= 1, plan);
    assert.ok(l.cloudLibraryStories > 0, plan);
    assert.equal(typeof l.personalSeries, 'boolean');
  }
});

test('TARIFF: Premium строго больше Free (расчётные лимиты соблюдены)', () => {
  const free = PLAN_LIMITS.free;
  for (const p of PREMIUM_PLANS) {
    const prem = PLAN_LIMITS[p];
    assert.ok(prem.storiesPerWeek > free.storiesPerWeek);
    assert.equal(prem.maxStoryLength, 'long');
    assert.equal(prem.voices, 'extended');
    assert.ok(prem.childProfiles > free.childProfiles);
    assert.ok(prem.cloudLibraryStories > free.cloudLibraryStories);
  }
});

test('TARIFF: Free-лимиты держат себестоимость в расчётных рамках (≤10 генераций/нед)', () => {
  // docs/cost-model.md: Free ≈ $0.85/мес при ~40 генерациях/мес; лимит 10/нед = 40/мес
  assert.ok(PLAN_LIMITS.free.storiesPerWeek <= 10);
  assert.ok(PLAN_LIMITS.free.cloudLibraryStories <= 50);
});

test('TARIFF: сброс недельных лимитов — ближайший понедельник 00:00 UTC', () => {
  const wed = new Date('2026-12-16T10:00:00Z'); // среда
  const next = nextWeekStart(wed);
  assert.equal(next.toISOString(), '2026-12-21T00:00:00.000Z');
  const sun = new Date('2026-12-20T23:59:00Z'); // воскресенье
  assert.equal(nextWeekStart(sun).toISOString(), '2026-12-21T00:00:00.000Z');
  const mon = new Date('2026-12-21T00:00:00.000Z'); // понедельник — уже новая неделя
  assert.equal(nextWeekStart(mon).toISOString(), '2026-12-28T00:00:00.000Z');
});
