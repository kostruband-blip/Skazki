import { test } from 'node:test';
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { createOpenAIClient } from '../lib/openai-client';

// F-12: тесты меряют РЕАЛЬНОЕ количество отправок провайдеру (mock fetch),
// а не количество логических вызовов.
const countedFetch = (handler: (count: number) => Response) => {
  let sends = 0;
  const fetchImpl = (async () => { sends += 1; return handler(sends); }) as unknown as typeof fetch;
  return { fetchImpl, sends: () => sends };
};

test('F-12: createOpenAIClient — ровно ОДНА отправка при ошибке провайдера (без скрытых повторов)', async () => {
  const c = countedFetch(() => new Response('server error', { status: 500 }));
  const client = createOpenAIClient('sk-test', c.fetchImpl);
  await assert.rejects(client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] }));
  assert.equal(c.sends(), 1);
});

test('F-12: TTS-вызов — тоже ровно одна отправка', async () => {
  const c = countedFetch(() => new Response('server error', { status: 500 }));
  const client = createOpenAIClient('sk-test', c.fetchImpl);
  await assert.rejects(client.audio.speech.create({ model: 'tts-1', voice: 'nova', input: 'часть', response_format: 'mp3' }));
  assert.equal(c.sends(), 1);
});

test('чувствительность теста: с maxRetries:1 провайдер получает ДВЕ отправки (как было до фикса)', async () => {
  const c = countedFetch(() => new Response('server error', { status: 500 }));
  const client = new OpenAI({ apiKey: 'sk-test', maxRetries: 1, fetch: c.fetchImpl });
  await assert.rejects(client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] }));
  assert.equal(c.sends(), 2);
});

test('успешный запрос — одна отправка, ответ проходит', async () => {
  const c = countedFetch(() => new Response(JSON.stringify({ id: '1', object: 'chat.completion', created: 0, model: 'gpt-4o-mini', choices: [{ index: 0, message: { role: 'assistant', content: '{"title":"Т","text":"текст"}' }, finish_reason: 'stop' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  const client = createOpenAIClient('sk-test', c.fetchImpl);
  const r = await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(c.sends(), 1);
  assert.ok(r.choices[0].message.content?.includes('текст'));
});
