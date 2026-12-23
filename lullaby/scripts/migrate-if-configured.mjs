#!/usr/bin/env node
// scripts/migrate-if-configured.mjs — применение миграций БД во время сборки.
//
// Зачем: владелец подключает базу, вставив ОДНУ строку DATABASE_URL в Vercel.
// Без этого скрипта пришлось бы запускать миграции вручную (CLI, локальная копия) —
// теперь таблицы создаются сами при первой же сборке после добавления переменной.
//
// Поведение:
//  • DATABASE_URL не задан → печатаем «пропускаем» и выходим с 0 (сборка идёт дальше,
//    сайт работает в local-режиме, как и раньше);
//  • задан → применяем миграции (они идемпотентны и защищены advisory lock, поэтому
//    повторные сборки и параллельные деплои безопасны);
//  • ошибка миграции → выходим с 1: Vercel в этом случае просто НЕ переключает сайт на
//    новую сборку, продолжает работать предыдущая версия, а причина видна в логе сборки.
//    Это честнее, чем молча работать на устаревшей схеме.
const url = process.env.DATABASE_URL;

if (!url || !url.trim()) {
  console.log('[migrate] DATABASE_URL не задан — миграции пропущены (сайт работает без базы данных).');
  process.exit(0);
}

console.log('[migrate] DATABASE_URL задан — применяем миграции…');
const { spawnSync } = await import('node:child_process');

const compile = spawnSync('npm', ['run', 'test:compile'], { stdio: 'inherit' });
if (compile.status !== 0) {
  console.error('[migrate] не удалось скомпилировать серверный код для миграций.');
  process.exit(1);
}

const run = spawnSync('node', ['.test-dist/server/db/migrate.js'], { stdio: 'inherit', env: process.env });
if (run.status !== 0) {
  console.error('[migrate] ОШИБКА миграции. Проверьте DATABASE_URL (строка подключения к PostgreSQL).');
  console.error('[migrate] Сайт продолжает работать на предыдущей версии сборки.');
  process.exit(1);
}
console.log('[migrate] миграции применены.');
