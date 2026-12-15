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

// F-15: общий deadline озвучки — таймаут части и старт новой части
test('F-15: таймаут части ограничен оставшимся временем (с запасом на обработку)', () => {
  const { partTimeoutMs, canStartPart, TTS_PART_TIMEOUT_MS } = require('../lib/tts');
  assert.equal(partTimeoutMs(55000), TTS_PART_TIMEOUT_MS); // много времени → обычный таймаут
  assert.equal(partTimeoutMs(30000), 29000);               // остаток - 1с запаса
  assert.equal(partTimeoutMs(900), 0);                     // почти нет времени
  assert.equal(canStartPart(2000), true);
  assert.equal(canStartPart(1999), false);                 // новая часть не начинается
  assert.equal(canStartPart(0), false);
});

test('F-15: симуляция длинной озвучки — контролируемый отказ вместо обрыва', () => {
  const { partTimeoutMs, canStartPart, TTS_TOTAL_BUDGET_MS } = require('../lib/tts');
  let now = 0;
  const deadline = TTS_TOTAL_BUDGET_MS;
  let done = 0, refused = false;
  for (let i = 0; i < 4; i++) {
    const remaining = deadline - now;
    if (!canStartPart(remaining)) { refused = true; break; }
    // «часть занимает почти свой таймаут» (модель худшего случая)
    now += Math.max(partTimeoutMs(remaining), 1000) + 50;
    done++;
  }
  assert.equal(done, 2);      // две части успели (худший случай), третья — нет
  assert.equal(refused, true); // отказ контролируемый
});

// ===== F-15: интеграционные сценарии ограничения времени озвучки =====
test('F-15: одна часть аудио успешно генерируется', async () => {
  const { synthesizeTts, planTts } = require('../lib/tts');
  const plan = planTts('Короткая сказка.');
  const calls: number[] = [];
  const run = await synthesizeTts(plan, async (_p: string, timeoutMs: number) => { calls.push(timeoutMs); return new Uint8Array([1, 2, 3]); }, { deadlineAt: Date.now() + 55000 });
  assert.equal(run.ok, true);
  assert.equal(run.sentCalls, 1);
  assert.deepEqual(run.data, new Uint8Array([1, 2, 3]));
  assert.ok(calls[0] > 0 && calls[0] <= 45000); // таймаут части передан
});

test('F-15: несколько частей генерируются последовательно', async () => {
  const { synthesizeTts, planTts, TTS_CHUNK } = require('../lib/tts');
  const plan = planTts(('а'.repeat(TTS_CHUNK) + '. ').repeat(3) + 'конец');
  assert.ok(plan.calls >= 3);
  const order: string[] = [];
  const run = await synthesizeTts(plan, async (p: string) => { order.push(p.slice(0, 5)); return new Uint8Array([7]); }, { deadlineAt: Date.now() + 55000 });
  assert.equal(run.ok, true);
  assert.equal(order.length, plan.calls);
  assert.equal(run.data.length, plan.calls);
});

test('F-15: первая часть ест почти весь бюджет — следующая НЕ запускается (контролируемый timeout)', async () => {
  const { synthesizeTts, planTts, TTS_CHUNK } = require('../lib/tts');
  const plan = planTts(('б'.repeat(TTS_CHUNK) + '. ').repeat(2) + 'конец');
  assert.ok(plan.calls >= 2);
  let synthCalls = 0;
  const start = Date.now();
  const run = await synthesizeTts(
    plan,
    async () => { synthCalls++; await new Promise((r) => setTimeout(r, 120)); return new Uint8Array([1]); },
    { deadlineAt: start + 150, minPartMs: 80, slackMs: 10, partTimeoutMs: 5000 },
  );
  assert.equal(run.ok, false);
  assert.equal(run.kind, 'timeout');
  assert.equal(synthCalls, 1);          // вторая часть даже не начиналась
  assert.equal(run.sentCalls, 1);       // отправленных — одна
  assert.ok(Date.now() - start < 2000); // контролируемый отказ быстро
});

test('F-15: медленный внешний запрос прерывается по таймауту (не вечно)', async () => {
  const { synthesizeTts, planTts } = require('../lib/tts');
  const plan = planTts('Текст.');
  const start = Date.now();
  const run = await synthesizeTts(
    plan,
    (_p: string, _t: number) => new Promise((resolve) => setTimeout(() => resolve(new Uint8Array([1])), 10000)), // висит 10с
    { deadlineAt: start + 55000, partTimeoutMs: 80, slackMs: 10 },
  );
  assert.equal(run.ok, false);
  assert.equal(run.kind, 'timeout'); // F-21: таймаут классифицируется ОТДЕЛЬНО → HTTP 504, не 502
  assert.ok(Date.now() - start < 1000, `висел ${Date.now() - start}мс`);
});

test('F-15: ошибка OpenAI не приводит к бесконечному ожиданию и не возвращает неполный MP3', async () => {
  const { synthesizeTts, planTts, TTS_CHUNK } = require('../lib/tts');
  const plan = planTts(('в'.repeat(TTS_CHUNK) + '. ').repeat(2) + 'конец');
  let n = 0;
  const run = await synthesizeTts(
    plan,
    async () => { n += 1; if (n === 2) throw new Error('openai 500'); return new Uint8Array([1]); },
    { deadlineAt: Date.now() + 55000 },
  );
  assert.equal(run.ok, false);          // НЕТ успешного результата с данными
  assert.equal(run.kind, 'error');
  assert.equal(run.sentCalls, 2);       // ошибка на второй части (первая отправлена)
});

test('F-15: фактическое время не выходит за внутренний deadline (с техническим запасом)', async () => {
  const { synthesizeTts, planTts, TTS_CHUNK } = require('../lib/tts');
  const plan = planTts(('г'.repeat(TTS_CHUNK) + '. ').repeat(4) + 'конец');
  const start = Date.now();
  const budget = 300;
  const run = await synthesizeTts(
    plan,
    async () => { await new Promise((r) => setTimeout(r, 60)); return new Uint8Array([1]); },
    { deadlineAt: start + budget, minPartMs: 50, slackMs: 10, partTimeoutMs: 5000 },
  );
  const elapsed = Date.now() - start;
  assert.ok(elapsed <= budget + 500, `elapsed=${elapsed}`);
  assert.equal(run.ok, false); // части не успели — контролируемый отказ
});

test('F-15: резерв бюджета освобождается по sentCalls при ошибке (без двойного списания)', async () => {
  const { synthesizeTts, planTts, TTS_CHUNK, TTS_OVERHEAD_PER_CALL } = require('../lib/tts');
  const plan = planTts(('д'.repeat(TTS_CHUNK) + '. ').repeat(2) + 'конец');
  const run = await synthesizeTts(plan, async (p: string) => { if (p.length > 100) throw new Error('fail'); return new Uint8Array([1]); }, { deadlineAt: Date.now() + 55000 });
  assert.equal(run.ok, false);
  const sentChars = plan.parts.slice(0, run.sentCalls).reduce((n: number, p: string) => n + p.length, 0) + TTS_OVERHEAD_PER_CALL * run.sentCalls;
  assert.ok(sentChars < plan.chars); // освобождается неиспользованная часть
  assert.ok(sentChars > 0);
});
