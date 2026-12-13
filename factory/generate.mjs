#!/usr/bin/env node
// Генератор приложений фабрики: тема → стиль+контент (Gemini) → SVG с кэшем → apps/<slug> → QA.
//   node factory/generate.mjs --pick                       # выбрать свободную тему из apps/topics.txt
//   node factory/generate.mjs --topic "quiz | ... | 5-7" [--slug x] [--skip-qa]
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { askJson, askText } from './gemini.mjs';
import { validateContent, validateSvg, translit, forbidden } from './lib/validate.mjs';
import { auditImage } from './qa.mjs';
import { mapAge } from './lib/ages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINES = ['missions', 'reader', 'trainer', 'quiz'];
const FREE_LEVELS = 4;

// Достаём hex-цвет из строки модели («#a1b2c3», «a1b2c3», «#abc» → #A1B2C3)
function hexOf(value) {
  if (typeof value !== 'string') return null;
  const six = value.match(/#?([0-9A-Fa-f]{6})\b/);
  if (six) return '#' + six[1];
  const three = value.match(/#?([0-9A-Fa-f]{3})\b/);
  if (three) return '#' + three[1].split('').map((c) => c + c).join('');
  return null;
}

// Мягкая нормализация ответа стиля: чиним формат цветов, не трогая остальное
function normalizeStyle(style) {
  if (!style || typeof style !== 'object') return style;
  const p = style.palette;
  if (p && typeof p === 'object') {
    for (const key of ['primary', 'bg', 'text']) {
      const hex = hexOf(p[key]);
      if (hex) p[key] = hex;
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(p.primary || '')) {
      const any = JSON.stringify(p).match(/#([0-9A-Fa-f]{6})\b/);
      if (any) p.primary = '#' + any[1];
    }
  }
  return style;
}

function validStyle(style) {
  return !!(style && style.palette && /^#[0-9A-Fa-f]{6}$/.test(style.palette.primary || '') && typeof style.styleGuide === 'string' && style.styleGuide.length > 10);
}

export function readTopics(file = join(root, 'apps', 'topics.txt')) {
  return readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
    .map((line) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length !== 3) return null;
      const [engine, topic, age] = parts;
      return ENGINES.includes(engine) && /^\d+-\d+$/.test(age) ? { line, engine, topic, age, slug: slugFor(topic) } : null;
    }).filter(Boolean);
}

export function slugFor(topic) {
  const s = translit(topic).replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '');
  return s || 'app';
}

// Темы, уже занятые папками apps/* или открытыми PR фабрики (список передаётся снаружи).
export function pickTopic(topics, taken) {
  const busy = new Set(taken);
  return topics.find((t) => !busy.has(t.slug) && !existsSync(join(root, 'apps', t.slug))) || null;
}

function stylePrompt(topic, age) {
  return `СТИЛЬ. Придумай единый style-guide для правдоподобной дружелюбной детской векторной графики (3-10 лет) к теме «${topic}» (возраст ${age}): предметы и животные узнаваемы (реалистичные пропорции, характерные черты вида — мордочка, уши, окрас, пятна), без чрезмерной стилизации, чтобы ребёнок сразу назвал, кто изображён.
Ответь ТОЛЬКО JSON (цвета — реальные шестизначные hex в формате #A1B2C3, не плейсхолдеры вроде #RRGGBB): {"styleGuide":"описание стиля на русском, 1-2 предложения: форма, толщина линий, настроение","palette":{"primary":"#RRGGBB","bg":"#RRGGBB","text":"#RRGGBB"},"mascotName":{"ru":"имя маскота","uk":"...","en":"..."},"scenes":{"mascot":"scene in English 15-30 words: the app mascot, one clear action, setting","joy":"scene in English: the mascot jumping with joy","celebrate":"scene in English: the mascot celebrating among confetti","pro":"scene in English: a happy child and the mascot with a gift box","diploma":"scene in English: a proud child holding a diploma scroll","sticker":"scene in English: a gold award medal with a ribbon"}}
Правила палитры: 5-6 тёплых мягких цветов, без кислотности, primary насыщенный но не ярко-кислотный, фон светлый. Никаких текстов, букв и цифр в описаниях сцен.`;
}

function contentPrompt(engine, topic, age) {
  const common = `КОНТЕНТ. Придумай контент детского веб-приложения по теме «${topic}» для возраста ${age}.
Жёсткие правила: добрый безопасный контент для детей 3-10 (без жестокости, страха, медицинских обещаний); никаких телефонов, адресов, ссылок, доменов, email; никаких упоминаний ИИ/AI и нейросетей; темы про дорогу и светофор: различай светофор автомобильный (три огонька — красный, жёлтый, зелёный, для машин) и светофор пешеходный (два огонька — красный и зелёный, человечек); идти можно только на зелёный свет пешеходного светофора, на зелёный автомобильного — нельзя, там едут машины; язык каждой строки — свой: ru, uk, en (украинский без русизмов, с і ї є ґ); никаких личных данных.
Ответь ТОЛЬКО JSON без markdown.`;
  const tail = `Поля pro и diploma обязательны везде:
"pro":{"title":{ru,uk,en},"text":{ru,uk,en ≤220},"benefits":[{ru,uk,en},{ru,uk,en},{ru,uk,en}]} — про платный полный курс в Telegram-боте владельца (без цены и без ссылок),
"diploma":{"title":{ru,uk,en},"text":{ru,uk,en}} — про грамоту с именем ребёнка для печати.`;
  const schemas = {
    missions: `Шаги квеста: "steps":[6 объектов], каждый {"id":"короткий-latin-id","title":{ru,uk,en ≤60},"text":{ru,uk,en ≤300},"scene":"English illustration scene 12-25 words: subject, one clear action, setting; no text, letters, or numbers in the picture"}.
Тема: ${topic}. Шаги идут по нарастанию: познакомиться → освоить → закрепить → применить. Никаких экстренных номеров в текстах (их добавляет движок из своей таблицы).`,
    reader: `Слова для чтения: "items":[8 объектов], каждый {"id":"latin-id","word":{ru,uk,en},"syllables":{"ru":["сло","ги"],"uk":[...],"en":[...]},"text":{ru,uk,en ≤120},"scene":"English illustration scene 12-25 words: subject, one clear action, setting; no text, letters, or numbers in the picture"}.
Слоги разбей правильно для каждого языка. Тема: ${topic}. Слова простые, знакомые детям.`,
    trainer: `Карточки тренажёра: "cards":[8 объектов], каждый {"id":"latin-id","letter":{"ru":"одна буква","uk":"буква для украинского","en":"letter for English"},"prompt":{ru,uk,en ≤80},"sound":{ru,uk,en ≤30},"scene":"English illustration scene 12-25 words: subject, one clear action, setting; no text, letters, or numbers in the picture"}.
Тема: ${topic}. Звук/действие должно быть весело повторять вслух.`,
    quiz: `Вопросы викторины: "questions":[6 объектов], каждый {"id":"latin-id","q":{ru,uk,en ≤120},"options":{"ru":[3 варианта ≤40],"uk":[3],"en":[3]},"correct":0|1|2,"scene":"English illustration scene 12-25 words: subject, one clear action, setting; no text, letters, or numbers in the picture"}.
Тема: ${topic}. Ровно 3 варианта, правильный ответ у каждого вопроса разный по индексу (0,1,2 по кругу).`
  };
  return `${common}\n${schemas[engine]}\n${tail}\nJSON имеет вид: {"title":{ru,uk,en},"tagline":{ru,uk,en},"steps|items|cards|questions":[...],"pro":{...},"diploma":{...}}`;
}


function engineImages(engine, content) {
  const ids = content[engine === 'missions' ? 'steps' : engine === 'reader' ? 'items' : engine === 'trainer' ? 'cards' : 'questions'];
  return (ids || []).map((x) => x.id);
}

export function buildAppJson({ slug, engine, style, content }) {
  const img = (name) => `/images/${slug}/${name}.svg`;
  const app = {
    slug, engine,
    title: content.title, tagline: content.tagline,
    age: null, // подставит вызывающая сторона
    palette: style.palette,
    images: {
      mascot: img('hero-mascot'), joy: img('mascot-joy'),
      celebrate: img('mascot-celebrate'), pro: img('pro-card'), sticker: img('sticker-reward')
    },
    freeLevels: FREE_LEVELS,
    pro: { image: img('pro-card'), ...content.pro },
    diploma: { image: img('diploma-art'), ...content.diploma }
  };
  const key = engine === 'missions' ? 'steps' : engine === 'reader' ? 'items' : engine === 'trainer' ? 'cards' : 'questions';
  app[key] = (content[key] || []).map((x) => ({ ...x, image: img(`img-${x.id}`) }));
  // Английские сцены для фабрики FLUX: базовые картинки (маскот, праздник, грамота…)
  const sc = style.scenes || {};
  const sceneMap = { 'hero-mascot': sc.mascot, 'mascot-joy': sc.joy, 'mascot-celebrate': sc.celebrate, 'pro-card': sc.pro, 'diploma-art': sc.diploma, 'sticker-reward': sc.sticker };
  const imageScenes = {};
  for (const [id, scene] of Object.entries(sceneMap)) if (scene) imageScenes[id] = scene;
  app.imageScenes = imageScenes;
  return app;
}

function imageJobs(slug, engine, style, content) {
  const scenes = style.scenes || {};
  const jobs = [
    { id: 'hero-mascot', scene: scenes.mascot || 'the app mascot standing full body and waving one paw in a friendly hello, green meadow with colorful flowers' },
    { id: 'mascot-joy', scene: scenes.joy || 'the app mascot jumping joyfully with both paws up in the air, green meadow and bright sky' },
    { id: 'mascot-celebrate', scene: scenes.celebrate || 'the app mascot celebrating with both paws raised among colorful falling confetti, festive bright background' },
    { id: 'pro-card', scene: scenes.pro || 'a cheerful 6-year-old child and the mascot side by side with a small gift box with a bright ribbon on the grass, green lawn with small flowers' },
    { id: 'diploma-art', scene: scenes.diploma || 'a proud and joyful 6-year-old child holding up high an open rolled diploma scroll tied with colorful ribbons, cozy bright room' },
    { id: 'sticker-reward', scene: scenes.sticker || 'a gold award medal with a bright five-pointed star and a colorful ribbon, plain bright background' }
  ];
  for (const x of content[engine === 'missions' ? 'steps' : engine === 'reader' ? 'items' : engine === 'trainer' ? 'cards' : 'questions'] || []) {
    jobs.push({ id: `img-${x.id}`, scene: x.scene || `иллюстрация: ${x.id}` });
  }
  return jobs;
}

function scaffold({ slug, engine }, app, rootDir = root) {
  const dir = join(rootDir, 'apps', slug);
  if (existsSync(dir)) throw new Error(`папка apps/${slug} уже существует — тема занята`);
  cpSync(join(rootDir, 'factory', 'template'), dir, { recursive: true });
  for (const f of ['package.json', 'package-lock.json']) {
    const p = join(dir, f);
    if (existsSync(p)) writeFileSync(p, readFileSync(p, 'utf8').replace(/\{\{SLUG\}\}/g, slug));
  }
  writeFileSync(join(dir, 'app.json'), JSON.stringify(app, null, 2) + '\n');
  const names = [`${slug}-app`, `${slug}-kids`, `${slug}-quest`];
  writeFileSync(join(dir, 'site.json'), JSON.stringify({
    site_url: `https://${names[0]}.vercel.app`,
    title: `${app.title.ru} / ${app.title.en}`,
    vercel_names: names, metrika_id: '', engine, ages: mapAge(app.age)
  }, null, 2) + '\n');
  const comp = { missions: ['Missions', 'missions', 'MissionsData'], reader: ['Reader', 'reader', 'ReaderData'],
                 trainer: ['Trainer', 'trainer', 'TrainerData'], quiz: ['Quiz', 'quiz', 'QuizData'] }[engine];
  for (const [g, lang] of [['(ru)', 'ru'], ['uk', 'uk'], ['en', 'en']]) {
    mkdirSync(join(dir, 'app', g), { recursive: true });
    writeFileSync(join(dir, 'app', g, 'page.tsx'),
      `import ${comp[0]}App, { type ${comp[2]} } from '@appkit/engines/${comp[1]}/${comp[0]}App';\n` +
      `import data from '../../app.json';\n\nexport default function Page() {\n  return <${comp[0]}App data={data as unknown as ${comp[2]} } lang="${lang}" />;\n}\n`);
  }
  return dir;
}

function placeholderSvg(palette) {
  const bg = (palette && palette.bg) || '#F0FDF4';
  const primary = (palette && palette.primary) || '#22C55E';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="${bg}"/><path d="M0 225 Q100 195 200 220 T400 215 V300 H0 Z" fill="${primary}" opacity="0.35"/><circle cx="330" cy="70" r="38" fill="${primary}" opacity="0.8"/><circle cx="200" cy="170" r="46" fill="${primary}"/><circle cx="182" cy="158" r="7" fill="#fff"/><circle cx="218" cy="158" r="7" fill="#fff"/><path d="M60 260 q20 -30 40 0" stroke="${primary}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M140 270 q20 -30 40 0" stroke="${primary}" stroke-width="6" fill="none" stroke-linecap="round"/></svg>`;
}

async function generateSvgs(dir, slug, style, content, engine, deps) {
  const { log } = deps;
  const out = join(dir, 'public', 'images', slug);
  mkdirSync(out, { recursive: true });
  let created = 0, cached = 0;
  const svg = placeholderSvg(style && style.palette);
  for (const job of imageJobs(slug, engine, style, content)) {
    const file = join(out, `${job.id}.svg`);
    if (existsSync(file) && auditImage(file).length === 0) { cached++; continue; }
    writeFileSync(file, svg);
    created++;
    log(`заготовка ${job.id}.svg (PNG-иллюстрации нарисует фабрика FLUX)`);
  }
  return { created, cached };
}

export async function generateApp(opts, deps = {}) {
  const { engine, topic, age, slug } = opts;
  const env = deps.env || process.env;
  const log = deps.log || ((m) => console.log(m));
  const askJsonImpl = deps.askJsonImpl || askJson;
  const askTextImpl = deps.askTextImpl || askText;
  const rootDir = deps.root || root;

  if (!ENGINES.includes(engine)) throw new Error(`неизвестный движок: ${engine}`);
  if (!/^\d+-\d+$/.test(age)) throw new Error(`некорректный возраст: ${age}`);
  if (!/^[a-z][a-z0-9-]{2,28}$/.test(slug)) throw new Error(`некорректный слаг: ${slug}`);
  if (existsSync(join(rootDir, 'apps', slug))) throw new Error(`apps/${slug} уже существует`);

  log(`Стиль для «${topic}»…`);
  let style = normalizeStyle(await askJsonImpl(stylePrompt(topic, age), { env }));
  if (!validStyle(style)) {
    log('Стиль не прошёл проверку — повторный запрос с уточнением…');
    style = normalizeStyle(await askJsonImpl(
      stylePrompt(topic, age) +
        '\n\nПредыдущий ответ был невалиден: ' + JSON.stringify(style).slice(0, 300) +
        '. Нужен palette.primary/bg/text — реальные hex-цвета вида #A1B2C3.',
      { env }
    ));
  }
  if (!validStyle(style)) throw new Error('Gemini вернул некорректный стиль: ' + JSON.stringify(style).slice(0, 400));

  log(`Контент (${engine})…`);
  let content = await askJsonImpl(contentPrompt(engine, topic, age), { env });
  if (!content || typeof content !== 'object') throw new Error('Gemini вернул некорректный контент');

  let app = buildAppJson({ slug, engine, style, content });
  app.age = age;
  let schemaErrors = validateContent(app);
  if (schemaErrors.length) {
    log('Контент не прошёл валидацию — повторный запрос с исправлениями…');
    content = await askJsonImpl(
      contentPrompt(engine, topic, age) +
        '\n\nПредыдущий ответ не прошёл валидацию:\n- ' + schemaErrors.join('\n- ') +
        '. Переформулируй: без пугающих слов (кровь, смерть, ужас и подобные), без ссылок, телефонов, адресов и медицинских обещаний.',
      { env }
    );
    if (!content || typeof content !== 'object') throw new Error('Gemini вернул некорректный контент (повтор)');
    app = buildAppJson({ slug, engine, style, content });
    app.age = age;
    schemaErrors = validateContent(app);
  }
  if (schemaErrors.length) throw new Error('контент не прошёл валидацию:\n  ' + schemaErrors.join('\n  '));

  const dir = scaffold({ slug, engine }, app, rootDir);
  log(`Каркас apps/${slug} создан`);

  const { created, cached } = await generateSvgs(dir, slug, style, content, engine, { ...deps, askJsonImpl, askTextImpl, env, log });
  log(`SVG: создано ${created}, из кэша ${cached}`);
  return { slug, dir, created, cached, app };
}

function parseArgs(argv) {
  const a = { skipQa: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pick') a.pick = true;
    else if (argv[i] === '--topic') a.topic = argv[++i];
    else if (argv[i] === '--slug') a.slug = argv[++i];
    else if (argv[i] === '--skip-qa') a.skipQa = true;
    else if (argv[i] === '--ignore-slugs') a.ignore = (argv[++i] || '').split(',').filter(Boolean);
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.pick) {
    const taken = a.ignore || [];
    const p = pickTopic(readTopics(), taken);
    if (!p) { console.error('::notice::все темы из apps/topics.txt заняты'); process.exit(3); }
    console.log(JSON.stringify(p));
    return;
  }
  if (!a.topic) { console.error('usage: generate.mjs --pick | --topic "engine | topic | age" [--slug x] [--skip-qa]'); process.exit(2); }
  const parts = a.topic.split('|').map((s) => s.trim());
  if (parts.length !== 3) throw new Error('тема должна быть вида: движок | тема | возраст');
  const [engine, topic, age] = parts;
  const slug = a.slug || slugFor(topic);
  const result = await generateApp({ engine, topic, age, slug });
  console.log(`ГОТОВО: apps/${result.slug} (SVG +${result.created}, кэш ${result.cached})`);
  if (!a.skipQa) {
    console.log('QA (включая сборку)…');
    execFileSync(process.execPath, [join(root, 'factory', 'qa.mjs'), '--app', join('apps', result.slug)], { stdio: 'inherit', cwd: root });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
}
