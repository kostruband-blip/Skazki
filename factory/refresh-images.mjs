#!/usr/bin/env node
// Переделка иллюстраций СУЩЕСТВУЮЩЕГО приложения в утверждённом живописном стиле
// (assets/illustration_style_prompt.txt — единственный источник стиля, утверждён 2026-12-11).
// Картинки — растровые PNG (водяные краски/гуашь): папка public/images/<slug>/, ссылки в app.json.
//   node factory/refresh-images.mjs --slug <slug> [--mascot "медвежонок"] [--only id1,id2] [--skip-qa]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { generateImage } from './flux.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Референсы стиля (эталоны владельца) — передаются модели картинками
function styleRefs() {
  const out = [];
  for (const f of ['style-reference.png', 'style-ref-1.png', 'style-ref-2.png']) {
    try {
      const buf = readFileSync(join(root, 'factory', 'assets', f));
      if (buf.length) out.push({ mime: 'image/png', data: buf.toString('base64') });
    } catch { /* нет файла — генерация без референса */ }
  }
  return out;
}

// Утверждённый промт стиля — единственный источник (assets/illustration_style_prompt.txt)
function loadStylePrompt() {
  const fallback = {
    style: "classic children's storybook illustration, hand-painted watercolor and gouache, visible brush strokes and paper texture, soft warm pastel palette, gentle diffused lighting, cozy detailed background, charming character design in the tradition of classic picture books, painterly, soft edges",
    negative: 'flat vector, flat cartoon, geometric shapes, solid color fills, uniform thick outlines, clipart, flat digital shading, 3D render, anime'
  };
  try {
    const txt = readFileSync(join(root, 'assets', 'illustration_style_prompt.txt'), 'utf8');
    const style = (txt.match(/STYLE:\s*\n?"([^"]+)"/) || [])[1];
    const negative = (txt.match(/NEGATIVE:\s*\n?"([^"]+)"/) || [])[1];
    if (style && negative) return { style, negative };
  } catch { /* файла нет — fallback */ }
  return fallback;
}

const ANIMAL_RULE = 'Животные — правдоподобные и узнаваемые: характерные черты вида и реалистичные пропорции; ребёнок должен сразу назвать, кто это. Сказочность не должна скрывать вид животного.';
const ROAD_RULE = 'Светофор на картинке — только пешеходный (тёмный корпус на столбе, два огонька — красный человечек сверху и зелёный снизу, человечек-сигнал). Автомобильный трёхцветный светофор НЕ рисуй и не ставь рядом второй светофор. Переходить можно только на зелёный пешеходного.';

function rasterPrompt(scene, palette, stylePack) {
  const { style: styleText, negative } = stylePack;
  const pal = palette && /^#[0-9A-Fa-f]{6}$/.test(palette.primary || '')
    ? `\nПалитра приложения: primary ${palette.primary}, фон ${palette.bg || ''}, текст ${palette.text || ''} — используй как основу.`
    : '';
  return `Нарисуй одну детскую иллюстрацию СТРОГО в этом стиле (дословно, без отклонений): "${styleText}"
Сцена: ${scene}.
${ANIMAL_RULE}
${ROAD_RULE}${pal}
На картинке НИКАКИХ надписей, букв, цифр, логотипов и водяных знаков.
Избегай полностью: ${negative}.
Композиция — горизонтальная, персонаж целиком в кадре, фон живописный и уютный.`;
}

const fileOf = (p) => String(p).split('?')[0].split('/').pop().replace(/\.(svg|png|jpe?g)$/i, '');
const IMG_EXT = /\.(svg|png|jpe?g)$/i;

// Сброс кэша браузера/прокси: после переделки поднимаем ?v=N в путях app.json
function bumpV(p) {
  if (typeof p !== 'string') return p;
  const base = p.split('?')[0];
  if (!IMG_EXT.test(base)) return p;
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

// Сжатие до веб-разума:800×600 (4:3), PNG-палитра — живопись держит цвет, вес ≤ ~300 КБ
async function encodePng(buf) {
  const sharp = (await import('sharp')).default;
  return sharp(buf)
    .rotate()
    .resize(800, 600, { fit: 'cover', position: 'attention' })
    .png({ palette: true, quality: 75, compressionLevel: 9, effort: 7 })
    .toBuffer();
}

function validatePngBuf(buf) {
  const errors = [];
  if (!buf || buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    errors.push('это не PNG');
  }
  if (buf && buf.length < 10 * 1024) errors.push(`слишком маленький файл: ${buf?.length ?? 0}B (похоже на пустую/ошибочную картинку)`);
  if (buf && buf.length > 1.5 * 1024 * 1024) errors.push(`слишком большой файл: ${buf.length}B`);
  return errors;
}

export async function refreshImages(opts, deps = {}) {
  const { slug, mascot = 'дружелюбный зверь-маскот', only = null, force = false } = opts;
  const log = deps.log || ((m) => console.log(m));
  const genImage = deps.generateImageImpl || generateImage;
  const rootDir = deps.root || root;
  if (!/^[a-z][a-z0-9-]{2,28}$/.test(slug)) throw new Error(`некорректный слаг: ${slug}`);
  const app = JSON.parse(readFileSync(join(rootDir, 'apps', slug, 'app.json'), 'utf8'));
  const out = join(rootDir, 'apps', slug, 'public', 'images', slug);
  mkdirSync(out, { recursive: true });
  const filter = only ? new Set(only) : null;
  const style = loadStylePrompt();
  const refs = styleRefs();
  // Возобновление: id, на которые app.json уже ссылается как на .png с существующим файлом
  const doneIds = new Set();
  if (!force) {
    const key0 = { missions: 'steps', reader: 'items', trainer: 'cards', quiz: 'questions' }[app.engine];
    const scan = (n) => {
      if (typeof n === 'string') {
        const clean = n.split('?')[0];
        if (/\.png$/i.test(clean)) doneIds.add(fileOf(clean));
      } else if (Array.isArray(n)) n.forEach(scan);
      else if (n && typeof n === 'object') Object.values(n).forEach(scan);
    };
    scan(app.images); scan(app.pro); scan(app.diploma); scan(app[key0] || []);
  }
  let created = 0;
  let quotaHit = false;
  const createdIds = new Set();
  for (const job of imageJobs(app, mascot)) {
    if (quotaHit) break;
    if (filter && !filter.has(job.id)) continue;
    const file = join(out, `${job.id}.png`);
    if (doneIds.has(job.id) && existsSync(file)) { log(`пропуск ${job.id} — уже переделан`); continue; }
    let ok = false;
    let lastErr = '';
    let firstErr = '';
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      let prompt = rasterPrompt(job.scene, app.palette || {}, style);
      if (attempt > 1) {
        if (/сеть|недоступны|timeout|quota|429/i.test(lastErr)) await new Promise((r) => setTimeout(r, 8000));
        prompt += `\n\nПредыдущая картинка не прошла проверку (${lastErr}). Сделай иначе, сохранив тот же стиль и сцену.`;
      }
      try {
        const raw = await genImage(prompt, { env: deps.env, images: refs, log });
        const png = await encodePng(raw);
        const errors = validatePngBuf(png);
        if (errors.length) { lastErr = errors.join('; '); continue; }
        writeFileSync(file, png);
        created++;
        createdIds.add(job.id);
        log(`PNG ${job.id}.png (${png.length}B)`);
        ok = true;
      } catch (e) {
        lastErr = e.message;
        if (!firstErr) firstErr = e.message;
        if (/QUOTA_EXHAUSTED/.test(e.message)) break; // дневной лимит — повторы бессмысленны
        if (/сеть|недоступны|timeout|quota|429|квота/i.test(e.message)) await new Promise((r) => setTimeout(r, 8000));
      }
      if (!firstErr) firstErr = lastErr;
    }
    if (/QUOTA_EXHAUSTED/.test(lastErr || '')) {
      quotaHit = true;
      log(`QUOTA_EXHAUSTED: дневной лимит Workers AI исчерпан на ${job.id} — останавливаемся, готовое сохраняем (${String(lastErr).slice(0, 200)})`);
      break;
    }
    if (!ok) throw new Error(`${job.id}: ${firstErr}${firstErr !== lastErr ? `\n[последняя попытка: ${lastErr}]` : ''} (после 3 попыток)`);
  }

  // app.json: для переделанных картинок .svg → .png (?v=1), остальным — обычный bumpV
  const upd = (v) => {
    if (typeof v !== 'string' || !IMG_EXT.test(v.split('?')[0])) return v;
    const id = fileOf(v);
    if (!createdIds.has(id)) return bumpV(v);
    const base = v.split('?')[0];
    if (/\.svg$/i.test(base)) return `${base.slice(0, -4)}.png?v=1`;
    return bumpV(v);
  };
  const key = { missions: 'steps', reader: 'items', trainer: 'cards', quiz: 'questions' }[app.engine];
  if (created > 0) {
    for (const x of app[key] || []) x.image = upd(x.image);
    if (app.images) for (const k of Object.keys(app.images)) app.images[k] = upd(app.images[k]);
    if (app.pro) app.pro.image = upd(app.pro.image);
    if (app.diploma) app.diploma.image = upd(app.diploma.image);
  }

  // Убираем осиротевшие файлы: на которые app.json не ссылается —
  // сравниваем ИМЯ ФАЙЛА с расширением (иначе старый svg с тем же id переживёт png)
  const referenced = new Set();
  const collect = (v) => {
    if (typeof v !== 'string') return;
    const clean = v.split('?')[0];
    if (IMG_EXT.test(clean)) referenced.add(clean.split('/').pop());
  };
  const walkRefs = (n) => {
    if (typeof n === 'string') collect(n);
    else if (Array.isArray(n)) n.forEach(walkRefs);
    else if (n && typeof n === 'object') Object.values(n).forEach(walkRefs);
  };
  walkRefs(app.images); walkRefs(app.pro); walkRefs(app.diploma);
  walkRefs(app[key] || []);
  for (const f of readdirSync(out)) {
    if (!IMG_EXT.test(f)) continue;
    if (referenced.has(f)) continue;
    rmSync(join(out, f));
    log(`удалена осиротевшая картинка ${f}`);
  }
  if (created > 0) {
    writeFileSync(join(rootDir, 'apps', slug, 'app.json'), JSON.stringify(app, null, 2) + '\n');
    log('app.json: пути картинок обновлены (.png, ?v=1) — кэш не помешает');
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
    else if (argv[i] === '--force') a.force = true;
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
  const { created } = await refreshImages({ slug: a.slug, mascot: a.mascot, only: a.only, force: a.force }, { root: rootDir });
  console.log(`ГОТОВО: ${a.slug} — переделано картинок: ${created}`);
  if (!a.skipQa) {
    console.log('QA (включая сборку)…');
    execFileSync(process.execPath, [join(root, 'factory', 'qa.mjs'), '--app', join('apps', a.slug)], { stdio: 'inherit', cwd: rootDir });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
}
