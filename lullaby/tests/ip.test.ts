import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveClientIp, isValidIp } from '../lib/ip';

// F-04.1: подмена заголовков не должна менять идентичность клиента
test('подмена X-Forwarded-For слева не влияет на идентичность (правый элемент — доверенный прокси)', () => {
  const h = (v: string) => ({ get: (n: string) => (n.toLowerCase() === 'x-forwarded-for' ? v : null) });
  const real = resolveClientIp(h('203.0.113.7'));
  const spoofed = resolveClientIp(h('1.2.3.4, 5.6.7.8, 203.0.113.7'));
  assert.equal(real.ip, '203.0.113.7');
  assert.equal(spoofed.ip, '203.0.113.7');
  assert.equal(real.ip, spoofed.ip);
});

test('несколько IP: берётся правый (добавленный прокси)', () => {
  const h = { get: () => '10.0.0.1, 203.0.113.9' };
  assert.equal(resolveClientIp(h).ip, '203.0.113.9');
});

test('заголовка нет → общий бакет unknown (лимиты не ослабляются)', () => {
  const h = { get: () => null };
  const r = resolveClientIp(h);
  assert.equal(r.ip, 'unknown');
  assert.equal(r.trusted, false);
});

test('некорректный IP → unknown', () => {
  const h = { get: () => 'not-an-ip, <script>alert(1)</script>' };
  assert.equal(resolveClientIp(h).ip, 'unknown');
  const h2 = { get: () => '999.999.999.999' };
  assert.equal(resolveClientIp(h2).ip, 'unknown');
});

test('обычный запрос через доверенную инфраструктуру: один корректный IP', () => {
  const h = { get: () => '2001:db8::1' };
  const r = resolveClientIp(h);
  assert.equal(r.ip, '2001:db8::1');
  assert.equal(r.trusted, true);
});

test('isValidIp: валидация формата', () => {
  assert.equal(isValidIp('192.168.0.1'), true);
  assert.equal(isValidIp('256.0.0.1'), false);
  assert.equal(isValidIp('192.168.0.01'), false);
  assert.equal(isValidIp('::1'), true);
  assert.equal(isValidIp('evil host; DROP'), false);
  assert.equal(isValidIp(''), false);
});
