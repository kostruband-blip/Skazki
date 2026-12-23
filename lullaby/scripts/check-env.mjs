#!/usr/bin/env node
// scripts/check-env.mjs — проверка готовности окружения (ТОЛЬКО имена и да/нет).
//
// Зачем: сайт умеет работать без внешних сервисов (демо-режим), но тогда часть
// функций недоступна. Скрипт показывает, что именно подключено, а что нет, и что
// из-за этого не работает. ЗНАЧЕНИЯ секретов НЕ читаются и НЕ печатаются —
// только факт «задано / не задано».
//
// Запуск локально:      node scripts/check-env.mjs
// Запуск с прод-настройками Vercel:  vercel env pull .env.production.local && node scripts/check-env.mjs
// (значения из .env читаются в память процесса и не выводятся)

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

// поддерживаем .env.local / .env.production.local / .env — как в Next.js
function loadEnvFiles() {
  const files = ['.env.production.local', '.env.local', '.env.production', '.env'];
  for (const f of files) {
    const full = path.join(process.cwd(), f);
    if (!existsSync(full)) continue;
    for (const line of readFileSync(full, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) continue;
      const key = m[1];
      let val = m[2].replace(/^["']|["']$/g, '');
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}
loadEnvFiles();

const env = process.env;
const has = (k) => Boolean(env[k] && String(env[k]).trim().length > 0);
const yes = (k) => (has(k) ? 'задано' : 'НЕ задано');

const rows = [
  ['OPENAI_API_KEY', 'включает генерацию новых сказок и озвучку голосом',
    'без него: сказка собирается из готовых фрагментов, озвучивает голос браузера'],
  ['GEMINI_API_KEY … GEMINI_KEY_3 (до 8 ключей)', 'бесплатная генерация сказок через Google AI Studio, без карты',
    'задан ключ — Gemini включается сам, отдельная переменная не нужна. Модели берутся из API и в коде не зашиты'],
  ['DATABASE_URL', 'аккаунты, облачная библиотека, синхронизация, кэш обложек',
    'без неё: «Сохранить в кабинет» и вход в кабинет недоступны'],
  ['KV_REST_API_URL / KV_REST_API_TOKEN', 'лимиты и бюджеты в production (Upstash Redis, бесплатно, без карты)',
    'без них в production генерация нейросетью БЛОКИРУЕТСЯ защитой (503); демо-режим работает'],
  ['RATE_LIMIT_SALT', 'соль для хеширования IP в лимитах', 'желательна в production'],
  ['SESSION_SECRET / AUTH_SECRET', 'сессии и токены кабинета', 'нужны вместе с базой данных'],
  ['CF_ACCOUNT_ID / CF_AI_TOKEN + IMAGE_GEN_MODE=cloudflare', 'бесплатная генерация обложек',
    'без них: готовые обложки public/worlds/*.jpg (это штатный режим)'],
];

console.log('\nСОННЫЙ ШЁПОТ — проверка окружения (значения секретов не показываются)\n');
for (const [name, what, without] of rows) {
  const keys = name.split(' / ').map((s) => s.trim().split('=')[0]);
  const done = keys.every((k) => has(k));
  console.log(`${done ? '✓' : '✗'} ${name.padEnd(46)} ${yes(keys[0])}`);
  console.log(`    нужно для: ${what}`);
  if (!done) console.log(`    ${without}`);
}

const openai = has('OPENAI_API_KEY');
const GEMINI_KEY_NAMES = ['GEMINI_API_KEY','GEMINI_API_KEY_2','GEMINI_API_KEY_3','GEMINI_API_KEY_4','GEMINI_API_KEY_5','GEMINI_KEY','GEMINI_KEY_2','GEMINI_KEY_3'];
const geminiKeyCount = GEMINI_KEY_NAMES.filter((n) => has(n)).length;
// STORY_PROVIDER больше не обязателен: провайдер определяется по наличию ключей Gemini
const explicitProvider = (env.STORY_PROVIDER || '').trim().toLowerCase();
const providerGemini = explicitProvider === 'gemini' || (explicitProvider !== 'openai' && geminiKeyCount > 0);
const db = has('DATABASE_URL');
console.log('\nИТОГ:');
console.log(`  • Сказки:      ${openai && (!providerGemini || geminiKeyCount > 0)
  ? `генерируются нейросетью (${providerGemini ? `Gemini, бесплатно, ключей: ${geminiKeyCount}` : 'OpenAI'})`
  : 'собираются из готовых фрагментов (нейросеть не подключена)'}`);
console.log(`  • Озвучка:     ${openai && !providerGemini ? 'голос нейросети' : 'голос браузера'}`);
if (openai && !(has('KV_REST_API_URL') || has('UPSTASH_REDIS_REST_URL')) && !(has('KV_REST_API_TOKEN') || has('UPSTASH_REDIS_REST_TOKEN'))) {
  console.log('  ! Ключ нейросети задан, но Redis (KV_REST_API_URL/TOKEN) не подключён: в рабочем режиме');
  console.log('    генерация сказок будет отвечать «Сервис временно недоступен». Подключите Upstash —');
  console.log('    это бесплатно и без карты (docs/connect-services.md, шаг 2).');
}
if (providerGemini && geminiKeyCount === 0) {
  console.log('  ! STORY_PROVIDER=gemini, но ни один ключ Gemini не задан (GEMINI_API_KEY … GEMINI_KEY_3).');
  console.log('    Возьмите бесплатный ключ в aistudio.google.com и добавьте в Vercel.');
}
if (providerGemini && geminiKeyCount > 0 && !openai) {
  console.log('  ! Ключи Gemini заданы, но генерация не включится: маршрут включается по OPENAI_API_KEY.');
  console.log('    Задайте OPENAI_API_KEY = любое непустое слово, например «включено» —');
  console.log('    это включатель, а не ключ; ключ Google сюда вставлять не нужно.');
}
if (providerGemini && geminiKeyCount > 0 && openai) {
  console.log('  • Имя ребёнка: не отправляется в Google (заменяется меткой и возвращается после ответа)');
  if (!has('RATE_LIMIT_SALT')) {
    console.log('  ! Не задан RATE_LIMIT_SALT: тогда солью для шифрования IP станет значение OPENAI_API_KEY,');
    console.log('    то есть общеизвестное слово. Задайте RATE_LIMIT_SALT — любую длинную случайную строку.');
  }
}
console.log(`  • Кабинет:     ${db ? 'доступен' : 'недоступен (нет базы данных)'}`);
console.log(`  • Обложки:     ${has('IMAGE_GEN_MODE') && has('CF_AI_TOKEN') ? 'генерируются' : 'готовые из public/worlds/'}`);
console.log('\nЧто делать: см. docs/launch-runbook.md §7 (решения владельца).\n');
