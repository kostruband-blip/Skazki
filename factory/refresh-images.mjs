#!/usr/bin/env node
// Переделка иллюстраций СУЩЕСТВУЮЩЕГО приложения в новом стиле:
// правдоподобный детский — животные узнаваемые, светофоры корректные.
//   node factory/refresh-images.mjs --slug <slug> [--mascot "медвежонок"] [--only id1,id2] [--skip-qa]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { askText } from './gemini.mjs';
import { validateSvg } from './lib/validate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Референс стиля (фото книжной иллюстрации от владельца) — передаётся модели картинкой
function styleReference() {
  try {
    const buf = readFileSync(join(root, 'factory', 'assets', 'style-reference.png'));
    return buf.length ? { mime: 'image/png', data: buf.toString('base64') } : undefined;
  } catch { return undefined; }
}

// Единый стиль переделки (правки владельца: «правдоподобный детский» → «сказочный как в лунных сказках», референс — фото книжной иллюстрации)
const STYLE_GUIDE = 'детская сказочная книжная иллюстрация — как в добрых старых книжках с картинками: мягкие объёмные формы, плавные цветовые переходы, лёгкие тени и тёплые света, насыщенные тёплые оттенки, уютное доброе настроение; персонажи живые и выразительные — у предметов могут быть лицо, руки, ноги (как у доброго светофора), большие тёплые глаза; при этом формы правдоподобны: животные и люди узнаваемы, реалистичные пропорции и характерные черты вида (мордочка, уши, окрас, пятна, рога, хобот) — сказочность через свет, тепло и характер, не через искажение силуэтов';
const ANIMAL_RULE = 'Животные — правдоподобные и узнаваемые: характерные черты вида и реалистичные пропорции; ребёнок должен сразу назвать, кто это. Сказочность не должна скрывать вид животного.';
const ROAD_RULE = 'Светофор на картинке — только пешеходный (правдоподобный: тёмный корпус на столбе, два огонька — красный человечек сверху и зелёный снизу, человечек-сигнал). Автомобильный трёхцветный светофор НЕ рисуй и не ставь рядом второй светофор. Переходить можно только на зелёный пешеходного.';

function svgPrompt(scene, palette) {
  const pal = palette && /^#[0-9A-Fa-f]{6}$/.test(palette.primary || '')
    ? `\nПалитра приложения: primary ${palette.primary}, фон ${palette.bg || ''}, текст ${palette.text || ''} — используй как основу.`
    : '';
  return `Нарисуй одну SVG-иллюстрацию в стиле: ${STYLE_GUIDE}
Сцена: ${scene}.
${ANIMAL_RULE}
${ROAD_RULE}${pal}
Требования: чистый SVG, viewBox="0 0 400 300", геометрические фигуры (path/circle/rect/ellipse/polygon/line), можно градиенты (linearGradient/radialGradient) для мягкого объёма, теней и света, минимум 10 примитивов, размер до 24 КБ, без <text>, без <script>, без внешних картинок и ссылок, крупные выразительные глаза у персонажей, мягкие скруглённые формы. Верни ТОЛЬКО один SVG-документ: открывающий тег <svg ...> и обязательно закрывающий </svg>, без пояснений и без markdown. Код компактный: без отступов, до 150 примитивов, до 14000 символов.`;
}

const fileOf = (p) => String(p).split('?')[0].split('/').pop().replace(/\.svg$/, '');

// Сброс кэша браузера/прокси: после переделки поднимаем ?v=N в путях app.json
function bumpV(p) {
  if (typeof p !== 'string') return p;
  const base = p.split('?')[0];
  if (!base.endsWith('.svg')) return p;
  const m = p.match(/[?&]v=(\d+)/);
  return m ? `${base}?v=${Number(m[1]) + 1}` : `${base}?v=2`;
}

// Сцена для контентной картинки: берём сохранённое описание, иначе собираем из полей предмета
function sceneFor(app, x) {
  if (typeof x.scene === 'string' && x.scene.trim()) return x.scene.trim();
  if (app.engine === 'quiz') return `Узнаваемая иллюстрация: ${x.options?.ru?.[x.correct] ?? x.id} — ${x.q?.ru ?? ''}`.trim();
  if (app.engine === 'reader') return `Узнаваемая иллюстрация к слову «${x.word?.ru ?? x.id}»: ${x.text?.ru ?? ''}`.trim();
  if (app.engine === 'trainer') return `Иллюстрация к вопросу «${x.prompt?.ru ?? ''}»: ${x.sound?.ru ?? ''}`.trim();
  return `Узнаваемая иллюстрация: ${x.title?.ru ?? x.id}`;
}

function imageJobs(app, mascot) {
  const im = app.images || {};
  const base = [
    [im.mascot, `главный маскот приложения — ${mascot}, дружелюбный, стоит и машет лапой`],
    [im.joy, `${mascot} радуется и подпрыгивает от радости`],
    [im.support, `${mascot} ободряюще кивает и улыбается`],
    [im.celebrate, `${mascot} празднует среди конфетти`],
    [im.pro, 'праздничная карточка полного доступа: подарок со звездой и лентой'],
    [app.diploma && app.diploma.image, 'грамота: раскрытый свиток с медалью и лентами'],
    [im.sticker, 'наградный стикер: медаль с золотой звездой']
  ];
  const jobs = [];
  const seen = new Set();
  for (const [file, scene] of base) {
    if (!file) continue;
    const id = fileOf(file);
    if (seen.has(id)) continue;
    seen.add(id);
    jobs.push({ id, scene });
  }
  const key = { missions: 'steps', reader: 'items', trainer: 'cards', quiz: 'questions' }[app.engine];
  if (!key) throw new Error(`неизвестный движок: ${app.engine}`);
  for (const x of app[key] || []) {
    // Имя файла берём из app.json (у ручных приложений свои имена: img-elephant, step-road)
    const id = x.image ? fileOf(x.image) : `img-${x.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    jobs.push({ id, scene: sceneFor(app, x) });
  }
  return jobs;
}

export async function refreshImages(opts, deps = {}) {
  const { slug, mascot = 'дружелюбный зверь-маскот', only = null } = opts;
  const log = deps.log || ((m) => console.log(m));
  const askTextImpl = deps.askTextImpl || askText;
  const rootDir = deps.root || root;
  if (!/^[a-z][a-z0-9-]{2,28}$/.test(slug)) throw new Error(`некорректный слаг: ${slug}`);
  const app = JSON.parse(readFileSync(join(rootDir, 'apps', slug, 'app.json'), 'utf8'));
  const out = join(rootDir, 'apps', slug, 'public', 'images', slug);
  mkdirSync(out, { recursive: true });
  const filter = only ? new Set(only) : null;
  let created = 0;
  for (const job of imageJobs(app, mascot)) {
    if (filter && !filter.has(job.id)) continue;
    const file = join(out, `${job.id}.svg`);
    let ok = false;
    let lastErr = '';
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      let prompt = svgPrompt(job.scene, app.palette || {});
      if (attempt > 1) {
        if (/сеть|недоступны|timeout|quota|429/i.test(lastErr)) await new Promise((r) => setTimeout(r, 8000));
        prompt += `\n\nПредыдущий ответ не прошёл проверку (${lastErr}). Верни строго один SVG-документ с закрывающим тегом </svg>, без пояснений.`;
      }
      const raw = await askTextImpl(prompt, { env: deps.env, image: styleReference() });
      const m = String(raw).match(/<svg[\s\S]*?<\/svg>/i);
      if (!m) { lastErr = 'в ответе нет <svg>...</svg>'; continue; }
      const errors = validateSvg(m[0]);
      if (errors.length) { lastErr = errors.join('; '); continue; }
      writeFileSync(file, m[0].trim() + '\n');
      created++;
      log(`SVG ${job.id}.svg`);
      ok = true;
    }
    if (!ok) throw new Error(`${job.id}: ${lastErr} (после 3 попыток)`);
  }
  // Убираем осиротевшие файлы: на которые app.json не ссылается (например, img-q1 при ссылке img-elephant)
  const referenced = new Set();
  const collect = (v) => {
    if (typeof v !== 'string') return;
    const clean = v.split('?')[0]; // пути с ?v=2 тоже считаются ссылками
    if (clean.endsWith('.svg')) referenced.add(fileOf(clean));
  };
  const walkRefs = (n) => {
    if (typeof n === 'string') collect(n);
    else if (Array.isArray(n)) n.forEach(walkRefs);
    else if (n && typeof n === 'object') Object.values(n).forEach(walkRefs);
  };
  walkRefs(app.images); walkRefs(app.pro); walkRefs(app.diploma);
  const keyRefs = { missions: 'steps', reader: 'items', trainer: 'cards', quiz: 'questions' }[app.engine];
  walkRefs(app[keyRefs] || []);
  for (const f of readdirSync(out)) {
    if (!f.endsWith('.svg')) continue;
    if (referenced.has(f.replace(/\.svg$/, ''))) continue;
    rmSync(join(out, f));
    log(`удалена осиротевшая картинка ${f}`);
  }
  if (created > 0) {
    const key = { missions: 'steps', reader: 'items', trainer: 'cards', quiz: 'questions' }[app.engine];
    for (const x of app[key] || []) x.image = bumpV(x.image);
    if (app.images) for (const k of Object.keys(app.images)) app.images[k] = bumpV(app.images[k]);
    if (app.pro) app.pro.image = bumpV(app.pro.image);
    if (app.diploma) app.diploma.image = bumpV(app.diploma.image);
    writeFileSync(join(rootDir, 'apps', slug, 'app.json'), JSON.stringify(app, null, 2) + '\n');
    log('app.json: пути картинок обновлены (?v= сброшен) — кэш не помешает');
  }
  return { created };
}

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slug') a.slug = argv[++i];
    else if (argv[i] === '--mascot') a.mascot = argv[++i];
    else if (argv[i] === '--only') a.only = (argv[++i] || '').split(',').filter(Boolean);
    else if (argv[i] === '--skip-qa') a.skipQa = true;
    else if (argv[i] === '--root') a.root = argv[++i];
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.slug) {
    console.error('usage: refresh-images.mjs --slug <slug> [--mascot "медвежонок"] [--only id1,id2] [--skip-qa] [--root <repo>]');
    process.exit(2);
  }
  const rootDir = a.root || root;
  const { created } = await refreshImages({ slug: a.slug, mascot: a.mascot, only: a.only }, { root: rootDir });
  console.log(`ГОТОВО: ${a.slug} — переделано картинок: ${created}`);
  if (!a.skipQa) {
    console.log('QA (включая сборку)…');
    execFileSync(process.execPath, [join(root, 'factory', 'qa.mjs'), '--app', join('apps', a.slug)], { stdio: 'inherit', cwd: rootDir });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
}
