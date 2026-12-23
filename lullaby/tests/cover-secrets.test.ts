// tests/cover-secrets.test.ts — секреты генератора изображений не попадают в браузер.
// Правило проекта «секреты не в браузер»: CF_AI_TOKEN и CF_ACCOUNT_ID используются
// только на сервере (lib/cover-provider.ts вызывается из API-роута). Клиентский код
// (components/) не должен их упоминать, а в localStorage не должен попадать токен.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..'); // корень lullaby (тесты компилируются в .test-dist/tests)
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : [full];
});

test('COVER SECRETS: клиентский код не упоминает ключи генератора изображений', () => {
  const clientFiles = walk(path.join(ROOT, 'components')).filter((f) => /\.(ts|tsx)$/.test(f));
  assert.ok(clientFiles.length >= 5, 'клиентские файлы найдены');
  for (const file of clientFiles) {
    const src = readFileSync(file, 'utf8');
    for (const secret of ['CF_AI_TOKEN', 'CF_ACCOUNT_ID', 'api.cloudflare.com']) {
      assert.ok(!src.includes(secret), `${path.basename(file)} упоминает ${secret}`);
    }
    // и сам провайдер не должен импортироваться клиентскими компонентами
    assert.ok(!src.includes("from '@/lib/cover-provider'"), `${path.basename(file)} импортирует серверный провайдер`);
  }
});

test('COVER SECRETS: токен используется только в заголовке серверного запроса', () => {
  const src = readFileSync(path.join(ROOT, 'lib', 'cover-provider.ts'), 'utf8');
  assert.ok(src.includes('Authorization: `Bearer ${token}`'), 'токен в заголовке Authorization');
  assert.ok(!/NEXT_PUBLIC_[A-Z_]*CF/.test(src), 'нет публичных NEXT_PUBLIC-переменных с ключами');
  const route = readFileSync(path.join(ROOT, 'app', 'api', 'generate-cover', 'route.ts'), 'utf8');
  assert.ok(!route.includes('CF_AI_TOKEN'), 'роут не разбрасывает токен — он передаётся провайдеру из env');
});
