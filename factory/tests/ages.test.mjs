import test from 'node:test';
import assert from 'node:assert/strict';
import { mapAge, TALENOOK_AGES } from '../lib/ages.mjs';

test('маппинг возраста в категории TaleNook', () => {
  assert.deepEqual(mapAge('4-6'), ['3-5']);
  assert.deepEqual(mapAge('3-5'), ['3-5']);
  assert.deepEqual(mapAge('7-10'), ['7-10']);
  assert.deepEqual(mapAge('5-7'), ['5-7']);
  for (const a of ['4-6', '5-7', '7-10', '3-5']) {
    assert.ok(TALENOOK_AGES.includes(mapAge(a)[0]));
  }
  assert.throws(() => mapAge('abc'));
});
