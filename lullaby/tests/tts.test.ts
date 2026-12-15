import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitText, planTts, TTS_CHUNK } from '../lib/tts';

test('разбиение не теряет текст: части склеиваются в исходный (с точностью до пробелов)', () => {
  const text = ('Сказка про лисёнка. ' .repeat(600)).trim(); // ~12k символов
  const parts = splitText(text);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= TTS_CHUNK, `часть ${p.length} > ${TTS_CHUNK}`);
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
});

test('короткий текст не режется', () => {
  assert.deepEqual(splitText('Просто сказка.'), ['Просто сказка.']);
});

test('границы частей — концы предложений, когда они есть в диапазоне', () => {
  const text = ('Маленькое предложение здесь. '.repeat(400)).trim();
  const parts = splitText(text);
  assert.ok(parts.length > 1);
  for (const p of parts.slice(0, -1)) assert.ok(/[.!?…\n]$/.test(p.trim()), `часть не на границе: …${p.slice(-10)}`);
});

test('патологический текст без пунктуации: части в пределах CHUNK, потерь нет', () => {
  const text = 'б'.repeat(9000);
  const parts = splitText(text);
  for (const p of parts) assert.ok(p.length <= TTS_CHUNK);
  assert.equal(parts.join(''), text);
});

test('план TTS отражает фактические внешние вызовы и символы', () => {
  const text = ('Текст для озвучки. '.repeat(300)).trim();
  const plan = planTts(text);
  assert.equal(plan.calls, plan.parts.length);
  assert.ok(plan.calls >= 1);
  assert.equal(plan.chars, text.length + 250 * plan.calls);
});

test('максимум одной части при тексте до CHUNK', () => {
  assert.equal(planTts('а'.repeat(TTS_CHUNK)).calls, 1);
  assert.equal(planTts('а'.repeat(TTS_CHUNK + 1) + '. конец').calls, 2);
});
