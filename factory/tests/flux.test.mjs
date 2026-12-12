import test from 'node:test';
import assert from 'node:assert/strict';
import { truncatePrompt, seedFor, buildFluxBody, MAX_PROMPT } from '../flux.mjs';

test('промт обрезается до 2048 символов, стиль в начале сохраняется', () => {
  const style = 'STYLE-START watercolor gouache storybook';
  const p = `${style} ` + 'хвост '.repeat(800);
  const t = truncatePrompt(p);
  assert.ok(t.length <= MAX_PROMPT, `длина ${t.length}`);
  assert.ok(t.startsWith(style), 'стиль должен остаться в начале');
});

test('короткий промт не меняется', () => {
  assert.equal(truncatePrompt('раз два'), 'раз два');
});

test('seed детерминирован от «слаг + номер картинки»', () => {
  assert.equal(seedFor('safekids', 3), seedFor('safekids', 3));
  assert.notEqual(seedFor('safekids', 3), seedFor('safekids', 4));
  assert.notEqual(seedFor('safekids', 3), seedFor('pravila-bezopasnosti-na-doro', 3));
  const s = seedFor('safekids', 1);
  assert.ok(Number.isInteger(s) && s >= 0 && s <= 0xffffffff);
});

test('тело запроса — строго {prompt, steps}: seed API не принимает (HTTP 400)', () => {
  const b = buildFluxBody('раз два три', { seed: 42 });
  assert.deepEqual(Object.keys(b).sort(), ['prompt', 'steps']);
  assert.equal(b.steps, 8);
  assert.equal(b.prompt, 'раз два три');
  assert.ok(!('seed' in b) && !('num_steps' in b) && !('width' in b) && !('height' in b), 'нет лишних полей (они дают HTTP 400)');
});
