import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioCacheKey } from '../lib/audio-cache';

test('одинаковые параметры → одинаковый ключ (SHA-256)', async () => {
  const a = await audioCacheKey('Текст сказки', 'nova', 0.85, 'ru');
  const b = await audioCacheKey('Текст сказки', 'nova', 0.85, 'ru');
  assert.ok(a && a.startsWith('/__audio/'));
  assert.equal(a, b);
  assert.equal(a!.length, '/__audio/'.length + 64); // sha-256 hex
});

test('разный голос / скорость / текст / язык → разные ключи', async () => {
  const base = await audioCacheKey('Текст', 'nova', 0.85, 'ru');
  assert.notEqual(base, await audioCacheKey('Текст', 'shimmer', 0.85, 'ru'));
  assert.notEqual(base, await audioCacheKey('Текст', 'nova', 0.68, 'ru'));
  assert.notEqual(base, await audioCacheKey('Другой текст', 'nova', 0.85, 'ru'));
  assert.notEqual(base, await audioCacheKey('Текст', 'nova', 0.85, 'en'));
});

test('без crypto.subtle ключ не строится (кэш просто не используется)', async () => {
  const subtle = globalThis.crypto.subtle;
  try {
    Object.defineProperty(globalThis.crypto, 'subtle', { value: undefined, configurable: true });
    assert.equal(await audioCacheKey('Текст', 'nova', 0.85, 'ru'), null);
  } finally {
    Object.defineProperty(globalThis.crypto, 'subtle', { value: subtle, configurable: true });
  }
});
