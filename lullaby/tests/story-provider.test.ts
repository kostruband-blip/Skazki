// tests/story-provider.test.ts — бесплатный провайдер сказок (Gemini) и честные возможности.
//
// Зачем: владелец не хочет (или не может) привязывать карту к OpenAI. Сказки можно
// генерировать бесплатным Gemini БЕЗ изменения роута /api/generate-story (ограничение
// аудита F-27 соблюдено) — подмена происходит в lib/openai-client.ts.
// Gemini подключается ТОЛЬКО по принципу фабрики (lib/gemini-dispatch.ts): нативный REST,
// карусель «ключ × модель», динамический список моделей. По умолчанию поведение прежнее байт в байт.
import './alias-register';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createOpenAIClient, storyProvider, storyBaseUrl, storyModel, storyApiKey, geminiKeyCount,
  neuralTtsAvailable, stripJsonFences, OPENAI_MODEL, NeuralTtsUnavailableError, nameProtectionEnabled,
} from '../lib/openai-client';
import { capabilities } from '../lib/capabilities';
import { API_BASE, KEY_NAMES, resetDispatch, keyTag } from '../lib/gemini-dispatch';

const countedFetch = (handler: (url: string, init: RequestInit) => Response) => {
  const calls: { url: string; body: string; auth: string }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const headers = (init.headers || {}) as Record<string, string>;
    calls.push({ url: String(url), body: String(init.body ?? ''), auth: headers.Authorization || headers.authorization || '' });
    return handler(String(url), init);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
};

const okJson = (content: string) => new Response(JSON.stringify({
  id: '1', object: 'chat.completion', created: 0, model: 'x',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
}), { status: 200, headers: { 'Content-Type': 'application/json' } });

test('PROVIDER: по умолчанию — прежний OpenAI, без обёрток и подмен', () => {
  assert.equal(storyProvider({}), 'openai');
  assert.equal(storyBaseUrl({}), undefined);
  assert.equal(storyModel({}), OPENAI_MODEL);
  assert.equal(storyProvider({ STORY_PROVIDER: 'что-то' }), 'openai', 'неизвестное значение не ломает работу');
  assert.equal(neuralTtsAvailable({ OPENAI_API_KEY: 'sk-x' }), true);
  assert.equal(neuralTtsAvailable({}), false);
});

test('PROVIDER: режим gemini — нативный REST, ключи из окружения, имя модели не задаётся в коде', () => {
  const env = { STORY_PROVIDER: 'gemini' } as Record<string, string | undefined>;
  assert.equal(storyProvider(env), 'gemini');
  assert.equal(API_BASE, 'https://generativelanguage.googleapis.com/v1beta/models', 'нативный REST, не «совместимый адрес»');
  assert.equal(storyBaseUrl(env), undefined, 'SDK-адрес для Gemini не подменяется — ходит свой диспетчер');
  assert.equal(storyApiKey('passed', { ...env, GEMINI_API_KEY: 'g-key' }), 'g-key');
  assert.equal(neuralTtsAvailable({ ...env, OPENAI_API_KEY: 'k', GEMINI_API_KEY: 'g' }), false, 'у Gemini в проекте нет озвучки');
  assert.equal(geminiKeyCount({ GEMINI_API_KEY: 'a', GEMINI_KEY_3: 'b', GEMINI_KEY: 'a' }), 2, 'ключи уникальны, порядок KEY_NAMES');
  assert.equal(KEY_NAMES.length, 8, 'поддерживается до восьми ключей');
});

// Поддельный Gemini: models.list + generateContent, всё локально, без сети.
function fakeGemini(opts: { models?: string[]; text?: string; usage?: number } = {}) {
  const models = opts.models ?? ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  const calls: { url: string; body: string; key: string }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    const headers = (init.headers || {}) as Record<string, string>;
    const key = headers['x-goog-api-key'] || headers['X-Goog-Api-Key'] || '';
    calls.push({ url: u, body: String(init.body ?? ''), key });
    if (u.includes(':generateContent')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: opts.text ?? '{"title":"Т","text":"текст"}' }] } }],
        usageMetadata: { totalTokenCount: opts.usage ?? 77 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      models: models.map((m) => ({ name: 'models/' + m, displayName: m, supportedGenerationMethods: ['generateContent'] })),
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

test('PROVIDER: запрос сказки уходит в нативный REST Gemini с ключом в заголовке', async () => {
  resetDispatch();
  const env = { STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'g-secret' } as Record<string, string | undefined>;
  const g = fakeGemini();
  const client = createOpenAIClient('ignored-key', g.fetchImpl, env);
  const r = await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] });
  const gen = g.calls.filter((c) => c.url.includes(':generateContent'));
  assert.equal(gen.length, 1, 'ровно одна отправка (F-12 сохранён)');
  assert.ok(gen[0].url.startsWith(API_BASE + '/'), `адрес: ${gen[0].url}`);
  assert.ok(gen[0].url.endsWith(':generateContent'), 'нативный метод generateContent');
  assert.ok(!gen[0].url.includes('g-secret'), 'ключа нет в URL');
  assert.equal(gen[0].key, 'g-secret', 'ключ в заголовке x-goog-api-key');
  assert.ok(gen[0].url.includes('gemini-3.5-flash-lite'), 'модель взята из models.list, а не из кода');
  assert.ok(!gen[0].body.includes('gpt-4o-mini'), 'жёстко зашитая модель роута не уходит провайдеру');
  assert.ok(gen[0].body.includes('"responseMimeType":"application/json"'), 'просим JSON');
  assert.equal(r.usage?.total_tokens, 77, 'расход токенов берётся из ответа провайдера');
  assert.equal(r.model, 'gemini-3.5-flash-lite');
});

test('PROVIDER: по умолчанию запрос идёт в OpenAI с прежней моделью', async () => {
  const c = countedFetch(() => okJson('{"title":"Т","text":"текст"}'));
  const client = createOpenAIClient('sk-test', c.fetchImpl, {} as Record<string, string | undefined>);
  await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] });
  assert.ok(c.calls[0].url.startsWith('https://api.openai.com/'), c.calls[0].url);
  assert.equal(c.calls[0].auth, 'Bearer sk-test');
  assert.ok(c.calls[0].body.includes('gpt-4o-mini'));
});

test('PROVIDER: ответ в ```json``` становится чистым JSON (иначе роут не разобрал бы)', async () => {
  assert.equal(stripJsonFences('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(stripJsonFences('  {"a":1}  '), '  {"a":1}  ', 'обычный JSON не трогаем');
  resetDispatch();
  const env = { STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'g' } as Record<string, string | undefined>;
  const g = fakeGemini({ text: '```json\n{"title":"Тихая сказка","text":"Жил-был…"}\n```' });
  const client = createOpenAIClient('k', g.fetchImpl, env);
  const r = await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] });
  const parsed = JSON.parse(String(r.choices[0].message.content)) as { title: string };
  assert.equal(parsed.title, 'Тихая сказка');
});

test('PROVIDER: озвучка нейросетью при Gemini — понятная ошибка, а не загадочный 401', async () => {
  const env = { STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'g' } as Record<string, string | undefined>;
  const c = countedFetch(() => okJson('{}'));
  const client = createOpenAIClient('k', c.fetchImpl, env);
  await assert.rejects(
    () => client.audio.speech.create({ model: 'tts-1', voice: 'nova', input: 'x', response_format: 'mp3' }),
    (e: Error) => e instanceof NeuralTtsUnavailableError && /голос браузера/i.test(e.message),
  );
  assert.equal(c.calls.length, 0, 'наружу за озвучкой не ходим');
});

test('CAPABILITIES: без ключей — сказки из фрагментов, голос браузера, кабинета нет', () => {
  const c = capabilities({});
  assert.deepEqual(c, { stories: 'assembled', tts: 'browser', accounts: false, covers: 'ready', nameProtection: false });
});

test('CAPABILITIES: OpenAI подключён — сказки нейросетью и голос нейросети', () => {
  const c = capabilities({ OPENAI_API_KEY: 'sk-x' });
  assert.equal(c.stories, 'ai');
  assert.equal(c.tts, 'ai');
  assert.equal(c.nameProtection, false, 'платный API OpenAI не обучается на данных API — защита имени не нужна');
});

test('CAPABILITIES: бесплатный Gemini — сказки нейросетью, но голос браузера', () => {
  const c = capabilities({ STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'g' });
  assert.equal(c.stories, 'ai');
  assert.equal(c.tts, 'browser', 'интерфейс сразу предложит голос браузера');
  assert.equal(c.nameProtection, true, 'имя ребёнка не уходит в бесплатный внешний сервис');
  // ключ Gemini задан, а «включатель» роута (OPENAI_API_KEY) — нет: честно говорим «собранная»
  const half = capabilities({ STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'g' });
  assert.equal(half.stories, 'assembled', 'без OPENAI_API_KEY роут генерации не включится');
});

// ── Плеер честно ведёт себя, когда озвучка нейросетью недоступна ─────────────────
// В проекте нет DOM-тест-раннера, поэтому поведение плеера закреплено проверкой исходника
// (тот же приём, что и в STRESS-тестах tests/demo.test.ts).
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const appSrc = () => readFileSync(path.join(ROOT, 'components/App.tsx'), 'utf-8');

test('PLAYER: по умолчанию озвучка нейросетью считается доступной (прежнее поведение)', () => {
  assert.ok(/function Player\(\{[^}]*neuralVoice=true\}/.test(appSrc()), 'у пропса значение по умолчанию true');
});

test('PLAYER: «только голос браузера» включается и для демо-сказки, и без озвучки нейросетью', () => {
  const src = appSrc();
  assert.ok(src.includes('const browserOnly=story.demo||!neuralVoice;'), 'единый признак browserOnly');
});

test('PLAYER: при голосе браузера нет запроса к платной озвучке', () => {
  const src = appSrc();
  // единственный вызов платной озвучки живёт в ветке `else` от `if(browserOnly)`
  const play = src.slice(src.indexOf('const play=async'), src.indexOf('const skip='));
  assert.ok(play.includes('if(browserOnly){'), 'первая ветка play — голос браузера');
  const elseAt = play.indexOf('else {if(!audio.current)');
  const ttsAt = play.indexOf("fetch('/api/generate-audio'");
  assert.ok(elseAt > 0 && ttsAt > elseAt, 'запрос /api/generate-audio находится в ветке, куда browserOnly не попадает');
});

test('PLAYER: перемотка, ползунок и «продолжить с…» скрыты при голосе браузера; голоса — режим browser', () => {
  const src = appSrc();
  assert.ok(src.includes("{!browserOnly&&<button className=\"icon-button\" onClick={()=>skip(-15)}"), 'кнопка «назад» скрыта');
  assert.ok(src.includes("{!browserOnly&&<button className=\"icon-button\" onClick={()=>skip(15)}"), 'кнопка «вперёд» скрыта');
  assert.ok(src.includes("mode={browserOnly?'browser':'openai'}"), 'выбор голоса переключается в режим браузера');
  assert.ok(src.includes("{browserOnly?t('голос браузера')"), 'подпись «голос браузера»');
});

test('APP: интерфейс узнаёт возможности сервера и передаёт их в плеер', () => {
  const src = appSrc();
  assert.ok(src.includes("fetch('/api/capabilities')"), 'запрос возможностей');
  assert.ok(src.includes("catch(()=>{});return()=>{alive=false}}"), 'ошибка запроса молча сохраняет прежнее поведение');
  assert.ok(src.includes("neuralVoice={caps.tts==='ai'}"), 'признак передан в Player');
});

// ── Защита имени ребёнка при внешнем бесплатном провайдере ─────────────────────
// Причина (проверено по документации Google 2026-12-23): на бесплатном уровне
// «Used to improve our products: Yes» — присланный текст может использоваться
// для улучшения их продуктов. Имя ребёнка туда уходить не должно.
import {
  anonymizeMessages, restoreName, scrubName, extractChildName, nameForms, NAME_TOKEN,
} from '../lib/openai-client';

const storyMessages = (name: string) => ([
  { role: 'system', content: `Ты автор сказок. Главный герой — медвежонок по имени ${name}, верный друг — зайчик. Учитывай русский род и падежи имени. Верни только JSON с полями title и text.` },
  { role: 'user', content: JSON.stringify({ profile: { name, age: '4-5', hero: 'Медвежонок' }, topic: 'дружба', continuation: `${name} вчера уже гулял в лесу.` }) },
]);

test('ИМЯ: включается только для внешнего бесплатного провайдера, не для OpenAI', () => {
  assert.equal(nameProtectionEnabled({}), false, 'по умолчанию (OpenAI) — прежнее поведение');
  assert.equal(nameProtectionEnabled({ STORY_PROVIDER: 'gemini' }), true);
  assert.equal(nameProtectionEnabled({ STORY_PROVIDER: 'gemini', STORY_NAME_PROTECTION: 'off' }), false, 'владелец может выключить явно');
});

test('ИМЯ: находится и в JSON профиля, и в системном промпте', () => {
  assert.equal(extractChildName(storyMessages('Маша')), 'Маша');
  assert.equal(extractChildName([{ role: 'system', content: 'Главный герой — зайчик по имени Петя, друг — мишка.' }]), 'Петя');
  assert.equal(extractChildName([{ role: 'user', content: '{"profile":{"name":""}}' }]), null, 'пустое имя — нечего защищать');
});

test('ИМЯ: ни в одном отправляемом сообщении имени ребёнка не остаётся', () => {
  const { messages, name } = anonymizeMessages(storyMessages('Маша'));
  assert.equal(name, 'Маша');
  const all = messages.map((m) => String(m.content)).join('\n');
  for (const form of ['Маша', 'Маши', 'Маше', 'Машу', 'Машей']) {
    assert.ok(!all.includes(form), `форма «${form}» не должна уходить провайдеру`);
  }
  assert.ok(all.includes(NAME_TOKEN), 'вместо имени — метка');
  assert.ok(all.includes('вчера уже гулял в лесу'), 'остальной текст продолжения сохранён');
  assert.ok(/не меняй в ней ни одной буквы/.test(all), 'модели объяснено, как обращаться с меткой');
});

test('ИМЯ: обычные слова, совпадающие с именем, не портятся', () => {
  assert.equal(scrubName('Как устроен мир и мир вокруг', 'Мир'), 'Как устроен мир и мир вокруг', 'строчные слова не трогаем');
  assert.ok(scrubName('Мир удивился', 'Мир').startsWith(NAME_TOKEN), 'имя с заглавной — заменяем');
});

test('ИМЯ: метка возвращается в текст сказки, включая случай с окончанием', () => {
  assert.equal(restoreName(`${NAME_TOKEN} улыбнулась и уснула.`, 'Маша'), 'Маша улыбнулась и уснула.');
  assert.equal(restoreName(`Рядом сидел ${NAME_TOKEN}а.`, 'Маша'), 'Рядом сидел Маша.', 'лишнее окончание модели убрано');
  assert.equal(restoreName('Обычный текст без метки', 'Маша'), 'Обычный текст без метки');
});

test('ИМЯ: полный круг — в Google уходит метка, родителю возвращается имя', async () => {
  resetDispatch();
  const env = { STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'g-secret' } as Record<string, string | undefined>;
  const g = fakeGemini({ text: JSON.stringify({ title: `Сказка для ${NAME_TOKEN}`, text: `${NAME_TOKEN} закрыла глазки и уснула.` }) });
  const client = createOpenAIClient('k', g.fetchImpl, env);
  const msgs = storyMessages('Даша') as { role: 'system' | 'user'; content: string }[];
  const r = await client.chat.completions.create({ model: 'gpt-4o-mini', messages: msgs });
  const sent = g.calls.filter((c) => c.url.includes(':generateContent')).map((c) => c.body);
  assert.equal(sent.length, 1);
  assert.ok(!sent[0].includes('Даша'), 'имя ребёнка не отправлено провайдеру');
  assert.ok(!sent[0].includes('Даши'), 'и падежные формы не отправлены');
  assert.ok(sent[0].includes('[ИМЯ]'), 'вместо имени ушла метка');
  const parsed = JSON.parse(String(r.choices[0].message.content)) as { title: string; text: string };
  assert.equal(parsed.title, 'Сказка для Даша');
  assert.equal(parsed.text, 'Даша закрыла глазки и уснула.', 'родитель видит настоящее имя');
});

test('ИМЯ: для OpenAI запрос не меняется ни на символ', async () => {
  const sent: string[] = [];
  const fetchImpl = (async (_u: string | URL | Request, init: RequestInit = {}) => {
    sent.push(String(init.body ?? ''));
    return new Response(JSON.stringify({ id: '1', object: 'chat.completion', created: 0, model: 'x', choices: [{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  const client = createOpenAIClient('sk-test', fetchImpl, {} as Record<string, string | undefined>);
  await client.chat.completions.create({ model: 'gpt-4o-mini', messages: storyMessages('Даша') as { role: 'system' | 'user'; content: string }[] });
  assert.ok(sent[0].includes('Даша'), 'прежнее поведение сохранено');
  assert.ok(!sent[0].includes('[ИМЯ]'), 'меток в обычном режиме нет');
});

test('ИМЯ: формы имени строятся с запасом, но не разрушают текст', () => {
  const forms = nameForms('Оля');
  assert.ok(forms.includes('Оля') && forms.includes('Оли') && forms.includes('Олей'));
  assert.deepEqual(nameForms('Я'), ['Я'], 'однобуквенное имя — только оно само');
  assert.deepEqual(nameForms(''), []);
});

// ── «Включатель» OPENAI_API_KEY: значение никуда не отправляется ────────────────
// Владелец спрашивал, зачем нужна переменная OPENAI_API_KEY в режиме Gemini.
// Ответ: это только включатель маршрута (!!process.env.OPENAI_API_KEY в нетронутом
// по F-27 роуте). Доказано и закреплено здесь: достаточно любого слова, и это слово
// не уходит ни Google, ни OpenAI.
test('ВКЛЮЧАТЕЛЬ: значение OPENAI_API_KEY не отправляется провайдеру сказок', async () => {
  resetDispatch();
  const env = { STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'AIzaREAL-SECRET', OPENAI_API_KEY: 'включено' } as Record<string, string | undefined>;
  const g = fakeGemini();
  const client = createOpenAIClient('включено', g.fetchImpl, env);
  await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] });
  const gen = g.calls.filter((c) => c.url.includes(':generateContent'));
  assert.equal(gen.length, 1);
  assert.equal(gen[0].key, 'AIzaREAL-SECRET', 'в Google уходит ключ Gemini');
  const everything = g.calls.map((c) => c.url + ' ' + c.body + ' ' + c.key).join('\n');
  assert.ok(!everything.includes('включено'), 'слово-включатель провайдеру не отправляется');
  assert.ok(!everything.includes('api.openai.com'), 'в OpenAI не ходим вообще');
});

test('ВКЛЮЧАТЕЛЬ: озвучка при Gemini не ходит в OpenAI даже с заданным включателем', async () => {
  resetDispatch();
  const env = { STORY_PROVIDER: 'gemini', GEMINI_API_KEY: 'AIzaREAL-SECRET', OPENAI_API_KEY: 'включено' } as Record<string, string | undefined>;
  const g = fakeGemini();
  const client = createOpenAIClient('включено', g.fetchImpl, env);
  await assert.rejects(() => client.audio.speech.create({ model: 'tts-1', voice: 'nova', input: 'x', response_format: 'mp3' }),
    (e: Error) => e instanceof NeuralTtsUnavailableError);
  assert.equal(g.calls.length, 0, 'ни одного сетевого запроса');
});

// ── STORY_PROVIDER больше не обязателен ─────────────────────────────────────────
// Владелец спросил, зачем эта переменная нужна. Убрали: провайдер определяется по
// наличию ключей Gemini. Явное значение оставлено только как выбор при ключах обоих.
test('АВТОВЫБОР: ключ Gemini в окружении сам включает Gemini, без STORY_PROVIDER', async () => {
  resetDispatch();
  const env = { GEMINI_API_KEY: 'AIzaAUTO-SECRET', OPENAI_API_KEY: 'включено' } as Record<string, string | undefined>;
  assert.equal(storyProvider(env), 'gemini', 'достаточно ключа Google');
  assert.equal(neuralTtsAvailable(env), false, 'озвучка нейросетью выключена — голос браузера');
  assert.equal(nameProtectionEnabled(env), true, 'защита имени включается сама');
  assert.equal(capabilities(env).stories, 'ai');
  assert.equal(capabilities(env).tts, 'browser');
  const g = fakeGemini();
  const client = createOpenAIClient('включено', g.fetchImpl, env);
  await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x' }] });
  assert.ok(g.calls.some((c) => c.url.includes(':generateContent')), 'запрос ушёл в Gemini, а не в OpenAI');
});

test('АВТОВЫБОР: без ключей Gemini остаётся прежний OpenAI', () => {
  assert.equal(storyProvider({}), 'openai');
  assert.equal(storyProvider({ OPENAI_API_KEY: 'sk-real' }), 'openai');
  assert.equal(neuralTtsAvailable({ OPENAI_API_KEY: 'sk-real' }), true);
  assert.equal(nameProtectionEnabled({ OPENAI_API_KEY: 'sk-real' }), false, 'для OpenAI поведение прежнее');
});

test('АВТОВЫБОР: явный STORY_PROVIDER важнее — для случая, когда заданы ключи обоих', () => {
  const both = { GEMINI_API_KEY: 'AIzaX', OPENAI_API_KEY: 'sk-real' } as Record<string, string | undefined>;
  assert.equal(storyProvider(both), 'gemini', 'по умолчанию при обоих ключах — Gemini');
  assert.equal(storyProvider({ ...both, STORY_PROVIDER: 'openai' }), 'openai', 'владелец может выбрать OpenAI явно');
  assert.equal(storyProvider({ ...both, STORY_PROVIDER: 'gemini' }), 'gemini');
  assert.equal(storyProvider({ STORY_PROVIDER: 'чепуха' }), 'openai', 'мусор в переменной не ломает работу');
});

// ── Посредники со своим OpenAI-совместимым адресом (OpenRouter и т.п.) ───────────
// Владелец спрашивал: «подойдёт ли бесплатный OpenRouter». Технически — да, но такой
// адрес означает, что текст уходит ТРЕТЬЕЙ СТОРОНЕ. Поэтому: имя ребёнка прячем,
// а озвучку нейросетью не обещаем (tts-1 есть только на api.openai.com).
import { isOfficialOpenAI } from '../lib/openai-client';

test('ПОСРЕДНИК: официальный адрес OpenAI распознаётся, чужой — нет', () => {
  assert.equal(isOfficialOpenAI({}), true, 'по умолчанию — сам OpenAI');
  assert.equal(isOfficialOpenAI({ OPENAI_BASE_URL: 'https://api.openai.com/v1' }), true);
  assert.equal(isOfficialOpenAI({ OPENAI_BASE_URL: 'https://openrouter.ai/api/v1' }), false);
  assert.equal(isOfficialOpenAI({ OPENAI_BASE_URL: 'не адрес' }), false, 'мусор считаем чужим, это безопаснее');
});

test('ПОСРЕДНИК: имя ребёнка защищено и при своём адресе, а не только при Gemini', () => {
  const viaRouter = { OPENAI_BASE_URL: 'https://openrouter.ai/api/v1', OPENAI_API_KEY: 'sk-or-x' } as Record<string, string | undefined>;
  assert.equal(storyProvider(viaRouter), 'openai', 'провайдер остаётся openai');
  assert.equal(nameProtectionEnabled(viaRouter), true, 'но имя ребёнка третьей стороне не отдаём');
  assert.equal(neuralTtsAvailable(viaRouter), false, 'озвучки у посредника нет — не обещаем');
  assert.equal(capabilities(viaRouter).tts, 'browser', 'интерфейс сразу предложит голос браузера');
  assert.equal(capabilities(viaRouter).nameProtection, true);
});

test('ПОСРЕДНИК: настоящий OpenAI работает как раньше — с озвучкой и без меток', () => {
  const official = { OPENAI_API_KEY: 'sk-real' } as Record<string, string | undefined>;
  assert.equal(nameProtectionEnabled(official), false);
  assert.equal(neuralTtsAvailable(official), true);
  assert.equal(capabilities(official).tts, 'ai');
});

test('ПОСРЕДНИК: в запрос к чужому адресу имя ребёнка не уходит', async () => {
  resetDispatch();
  const sent: { url: string; body: string }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    sent.push({ url: String(url), body: String(init.body ?? '') });
    return new Response(JSON.stringify({ id: '1', object: 'chat.completion', created: 0, model: 'free/model',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ title: `Сказка для ${NAME_TOKEN}`, text: `${NAME_TOKEN} уснула.` }) } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  const env = { OPENAI_BASE_URL: 'https://openrouter.ai/api/v1', OPENAI_API_KEY: 'sk-or-x', STORY_MODEL: 'some/free-model' } as Record<string, string | undefined>;
  const client = createOpenAIClient('sk-or-x', fetchImpl, env);
  const msgs = storyMessages('Маша') as { role: 'system' | 'user'; content: string }[];
  const r = await client.chat.completions.create({ model: 'gpt-4o-mini', messages: msgs });
  assert.ok(sent[0].url.startsWith('https://openrouter.ai/'), 'запрос ушёл по заданному адресу');
  assert.ok(sent[0].body.includes('some/free-model'), 'модель подставлена');
  assert.ok(!sent[0].body.includes('Маша'), 'имя ребёнка третьей стороне не отправлено');
  const parsed = JSON.parse(String(r.choices[0].message.content)) as { text: string };
  assert.equal(parsed.text, 'Маша уснула.', 'родитель получил сказку с настоящим именем');
});
