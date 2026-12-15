// F-09: smoke-тесты API на запущенном production-сервере (без реальных ключей).
// Запуск: npm run build && npm run start & node tests/smoke-api.mjs
const base = process.env.SMOKE_BASE || 'http://localhost:3000';
let failed = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failed++;
};
const post = (path, body) => fetch(base + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.55' },
  body: JSON.stringify(body),
});

const html = await (await fetch(base + '/')).text();
ok('главная отдаётся и содержит заголовок', html.includes('Сонный шёпот') || html.includes('Сонный Шёпот'));
ok('F-08: аналитика НЕ загружается без согласия (нет mc.yandex.ru в HTML)', !html.includes('mc.yandex.ru'));
ok('F-08: есть механизм согласия', html.includes('Метрик') || html.includes('consent'));

const bad = await post('/api/generate-story', { profile: { name: '', age: '4-5' }, topic: 'kind' });
ok('generate-story: некорректный ввод → 400', bad.status === 400);

const demo = await post('/api/generate-story', {
  profile: { name: 'Тест', age: '4-5', companion: 'мишка' },
  topic: 'kind', language: 'ru', hero: 'Лисёнок', friend: 'Звёздочка', location: 'Волшебный лес', memory: [], length: 'long',
});
const demoData = demo.ok ? await demo.json() : {};
ok('generate-story: демо-режим без ключа → 200 с title/text', demo.status === 200 && !!demoData.title && !!demoData.text, `status=${demo.status}`);

const audioNoKey = await post('/api/generate-audio', { text: 'Просто сказка.', voice: 'nova' });
ok('generate-audio: без ключа → контролируемый 503 (не 500)', audioNoKey.status === 503);

const audioTooLong = await post('/api/generate-audio', { text: 'а'.repeat(12001), voice: 'nova' });
ok('generate-audio: текст сверх лимита → 400', audioTooLong.status === 400);

const storyBadLang = await post('/api/generate-story', { profile: { name: 'Т', age: '4-5', companion: '' }, topic: 'kind', language: 'de' });
ok('generate-story: неизвестный язык → 400', storyBadLang.status === 400);

const authNoDb = await post('/api/v1/auth/login', { email: 'a@b.cc', password: 'password-1' });
ok('PR-03: auth без БД (local mode) → контролируемый 503 (не 500)', authNoDb.status === 503, `status=${authNoDb.status}`);

const accountPage = await fetch(base + '/account');
const accountHtml = accountPage.ok ? await accountPage.text() : '';
ok('UI: страница /account отдаётся и содержит кабинет', accountPage.status === 200 && (accountHtml.includes('account-wrap') || accountHtml.includes('Аккаунт')), `status=${accountPage.status}`);

const tooBig = await fetch(base + '/api/generate-story', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.56' },
  body: JSON.stringify({ pad: 'ю'.repeat(20000) }),
});
ok('F-16: слишком большое тело → 413', tooBig.status === 413);

const badJson = await fetch(base + '/api/generate-story', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.57' },
  body: '{сломанный json',
});
ok('F-16: некорректный JSON → контролируемый 400', badJson.status === 400);

console.log(failed ? `ПРОВАЛ: ${failed}` : 'Все smoke-проверки прошли');
process.exit(failed ? 1 : 0);
