import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateApp, readTopics, pickTopic, slugFor } from '../generate.mjs';
import { validateContent, validateSvg, translit, forbidden } from '../lib/validate.mjs';

test('translit/slug: кириллица → латиница, без пустых слагов', () => {
  assert.equal(slugFor('Дикие животные'), 'dikie-zhivotnye');
  assert.ok(slugFor('Цвета и формы').length > 3);
  assert.ok(/^[a-z0-9-]+$/.test(slugFor('Солнечная система')));
  assert.equal(translit('їжа'), 'yizha');
});

test('readTopics: 15+ валидных тем, pickTopic пропускает занятые', () => {
  const topics = readTopics();
  assert.ok(topics.length >= 15, `тем ${topics.length}`);
  assert.ok(topics.every((t) => ['missions', 'reader', 'trainer', 'quiz'].includes(t.engine)));
  const first = pickTopic(topics, []);
  assert.ok(first);
  const taken = topics.map((t) => t.slug);
  assert.equal(pickTopic(topics, taken), null);
});

test('forbidden: ловит ссылки, телефоны, .ru, ИИ; пропускает чистый текст', () => {
  assert.ok(forbidden('посмотри на https://example.com').some((h) => h.includes('ссылка')));
  assert.ok(forbidden('позвони +380501234567').some((h) => h.includes('телефон')));
  assert.ok(forbidden('сайт site.ru').length > 0);
  assert.ok(forbidden('это ИИ придумал').some((h) => h.includes('ИИ')));
  assert.deepEqual(forbidden('Добрый котик помог зайчику найти дорогу домой.'), []);
  assert.deepEqual(forbidden('#432818'), [], 'hex-цвет — не телефон');
  assert.deepEqual(forbidden('цвета #16A34A и #F0FDF4'), [], 'hex-цвета в строке — не телефон');
  assert.ok(forbidden('номер 4328181').some((h) => h.includes('телефон')), 'настоящие длинные числа ловим');
  assert.deepEqual(forbidden('Шагай ножками по тротуару и держись за руку.'), []);
  assert.ok(forbidden('возьми нож в руки').some((h) => h.includes('нож')));
});

test('validateSvg: принимает валидный, отвергает ломаный', () => {
  const ok = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${'<circle cx="1" cy="1" r="1"/><rect x="0" y="0" width="2" height="2"/><path d="M0 0 L1 1"/>'.repeat(8)}</svg>`;
  assert.ok(ok.length > 500);
  assert.deepEqual(validateSvg(ok), []);
  assert.ok(validateSvg('<svg viewBox="0 0 1 1"><circle/></svg>').some((e) => e.includes('примитивов')));
  assert.ok(validateSvg('<svg><script>x</script></svg>').length >= 1);
});

test('generateApp с моком Gemini: полный цикл без реальных запросов', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'factory-'));
  cpSync(new URL('../../factory/template', import.meta.url), join(tmp, 'factory', 'template'), { recursive: true });
  const style = {
    styleGuide: 'плоская дружелюбная векторная графика, скруглённые формы',
    palette: { primary: '#EA580C', bg: '#FFF7ED', text: '#2B2B3A' },
    mascotName: { ru: 'Лисёнок', uk: 'Лисенятко', en: 'Foxie' },
    scenes: { mascot: 'дружелюбный лисёнок машет лапой', joy: 'лисёнок радуется', support: 'лисёнок поддерживает',
      celebrate: 'лисёнок празднует', pro: 'карточка доступа', diploma: 'грамота', sticker: 'медаль' }
  };
  const content = {
    title: { ru: 'Тестовый квест', uk: 'Тестовий квест', en: 'Test quest' },
    tagline: { ru: 'Проверка конвейера', uk: 'Перевірка конвеєра', en: 'Pipeline check' },
    steps: Array.from({ length: 6 }, (_, i) => ({
      id: `step${i + 1}`, title: { ru: `Шаг ${i + 1}`, uk: `Крок ${i + 1}`, en: `Step ${i + 1}` },
      text: { ru: 'Описание шага для ребенка.', uk: 'Опис кроку для дитини.', en: 'Step description for a child.' },
      scene: 'сцена шага'
    })),
    pro: { title: { ru: 'Полный курс', uk: 'Повний курс', en: 'Full course' },
      text: { ru: 'Открой полный курс в Telegram-боте.', uk: 'Відкрий повний курс у Telegram-боті.', en: 'Unlock the full course in Telegram.' },
      benefits: Array.from({ length: 3 }, () => ({ ru: 'Бонус', uk: 'Бонус', en: 'Bonus' })) },
    diploma: { title: { ru: 'Грамота', uk: 'Грамота', en: 'Certificate' },
      text: { ru: 'Введи имя для грамоты.', uk: "Введи ім'я для грамоти.", en: 'Type a name for the certificate.' } }
  };
  const bigSvg = (id) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><!-- ${id} -->${'<circle cx="50" cy="50" r="20" fill="#f00"/><rect x="10" y="10" width="30" height="30" fill="#0f0"/><path d="M0 0 L400 300" stroke="#00f"/>'.repeat(6)}</svg>`;
  const deps = {
    root: tmp,
    askJsonImpl: async (prompt) => prompt.startsWith('СТИЛЬ') ? style : content,
    askTextImpl: async (prompt) => bigSvg('scene'),
    log: () => {}
  };
  const res = await generateApp({ engine: 'missions', topic: 'Тестовая тема', age: '4-6', slug: 'testquest' }, deps);
  assert.ok(res.dir.includes('testquest'));
  const app = JSON.parse(readFileSync(join(res.dir, 'app.json'), 'utf8'));
  assert.deepEqual(validateContent(app), []);
  assert.ok(existsSync(join(res.dir, 'site.json')));
  assert.ok(existsSync(join(res.dir, 'package-lock.json')), 'npm ci требует lock из шаблона');
  assert.ok(!readFileSync(join(res.dir, 'package-lock.json'), 'utf8').includes('{{SLUG}}'), 'слаг подставлен в lock');
  assert.ok(existsSync(join(res.dir, 'public', 'images', 'testquest', 'hero-mascot.svg')));
  assert.ok(existsSync(join(res.dir, 'app', 'uk', 'page.tsx')));
  // кэш: повторный запуск с существующей папкой падает (защита от дублей)
  await assert.rejects(() => generateApp({ engine: 'missions', topic: 'Тестовая тема', age: '4-6', slug: 'testquest' }, deps), /уже существует/);
});
