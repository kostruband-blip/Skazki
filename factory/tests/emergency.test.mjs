import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('таблица экстренных номеров: только разрешённые страны, номера на месте', () => {
  const src = readFileSync(new URL('../../appkit/engines/missions/emergency.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("'112'"), 'номер 112 должен быть в таблице');
  assert.ok(src.includes("'999'") && src.includes("'911'"));
  assert.ok(!/cc: '(ru|by)'/.test(src), 'российских/белорусских стран в таблице быть не должно');
  assert.ok(!/\.ru\b|\.by\b/.test(src), 'доменов .ru/.by в таблице быть не должно');
});
