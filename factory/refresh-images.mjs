#!/usr/bin/env node
// Переделка иллюстраций СУЩЕСТВУЮЩЕГО приложения в утверждённом живописном стиле
// (assets/illustration_style_prompt.txt — единственный источник стиля).
// Картинки — растровые PNG через Cloudflare Workers AI:
//   schnell (JSON) или klein-4b (multipart, с образцом стиля картинкой).
//   node factory/refresh-images.mjs --slug <slug> [--mascot "медвежонок"] [--only id1,id2]
//     [--model schnell|klein] [--style-ref <путь-к-картинке>] [--skip-qa] [--force] [--root <repo>]
//   node factory/refresh-images.mjs --slug <slug> --probe-scene <id> [--probes 3] [--model klein]
//     — пробы: N картинок одной сцены в factory/probes/, без правки приложения
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync, appendFileSync } from 'node:fs';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { generateImage, seedFor, MODEL_NAME, MODEL_KLEIN } from './flux.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const IMG_EXT = /\.(svg|png|jpe?g)$/i;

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

const ANIMAL_RULE = 'Животные — правдоподобные и узнаваемые: характерные черты вида и реалистичные пропорции зверя (звериная мордочка, лапы и хвост); у зверей НЕТ человеческих ступней, кистей и лица — зверь целиком зверь. На лапках — обычные пять аккуратных пальцев, без лишних и сросшихся. Ребёнок должен сразу назвать, кто это.';
const ROAD_RULE = 'Светофор на картинке — только пешеходный (тёмный корпус на столбе, два огонька — красный человечек сверху и зелёный снизу), стоит на улице у пешеходного перехода — НЕ в помещении. Автомобильный трёхцветный светофор НЕ рисуй.';
const NO_ROAD_RULE = 'Светофоры, дорожные знаки и разметку НЕ рисуй — сцена не про дорогу.';
const TEXT_RULE = 'На картинке НИКАКИХ надписей, букв, цифр, логотипов и водяных знаков. Никаких письмен и каракулей, похожих на буквы, — даже стилизованных и выдуманных. Никаких облачков с речью и диалоговых пузырей. Вывески и этикетки — пустые или с простыми узорами-цветами, без единого штриха, похожего на письмо. Медали, печати, свитки и упаковка — гладкие, без гравировки и письмен.';

// Стиль описывается ПЕРВЫМ: промт обрезается до 2048 символов с хвоста, стиль не теряется.
// Правило про светофор — ТОЛЬКО для дорожных сцен (иначе светофоры «протекают» в магазин и т.п.).
function rasterPrompt(scene, palette, stylePack) {
  const { style: styleText, negative } = stylePack;
  const pal = palette && /^#[0-9A-Fa-f]{6}$/.test(palette.primary || '')
    ? `\nПалитра приложения: primary ${palette.primary}, фон ${palette.bg || ''}, текст ${palette.text || ''} — используй как основу.`
    : '';
  const road = /дорог|переход|светофор|улиц|тротуар|зебр|traffic|road|cross/i.test(scene) ? ROAD_RULE : NO_ROAD_RULE;
  // Правило про животных — ТОЛЬКО когда сцена о них (иначе само правило зовёт зверей в кадр)
  const animal = /звер|медвеж|лис|белк|кот|собак|волк|кролик|панд|пони|тигр|лев|слон|жираф|ёж|утк|животн|маскот|squirrel|bear|fox|bunny|cat|dog/i.test(scene)
    ? `${ANIMAL_RULE} Никаких других животных в кадре, кроме указанных в сцене.`
    : 'Никаких животных в кадре — ни домашних, ни диких, ни игрушечных, ни на заднем плане.';
  return `Нарисуй одну детскую иллюстрацию СТРОГО в этом стиле (дословно, без отклонений): "${styleText}"
Сцена: ${scene}.
${animal}
${road}${pal}
${TEXT_RULE}
Избегай полностью: ${negative}, гладкая пластиковая заливка, игрушечный 3D-пластик.
Композиция: только герои, нужные по сцене, — без толп, без случайных зрителей и без лишних животных (если сцена явно о них не говорит). Не смешивай черты людей и животных: никаких людей с звериными ушами, мордами или хвостами и никаких зверей в человеческой одежде. Предметы — в правдоподобном положении и месте: розетки и выключатели — на стене, не в руках. Персонаж и все важные предметы целиком внутри кадра, с запасом 10–15% от каждого края; ничего не обрезано, ничего важного не размещай у самых краёв. Цвета — ЯРКИЕ и насыщенные, как в лучших детских книжках с акварелью: сочная зелень, синие и голубые акценты, алые и жёлтые ягоды и цветы, цветные детали одежды и интерьера. Несмотря на мягкий стиль, держи цвет насыщенным: ни в коем случае не блёклые, не выцветшие и не одноцветно-бежевые. Фон живописный и уютный.`;
}

// Строка про образцы стиля — в самое начало промта (при обрезке не теряется)
function refLine(refs) {
  return refs.length
    ? 'Стиль строго как на приложенных образцах стиля: сохрани мазки кисти, палитру и фактуру бумаги. Образец — ТОЛЬКО манера живописи: персонажей, предметы и интерьер из образца НЕ переносить в сцену.\n'
    : '';
}

// Образцы стиля для klein: до 4 картинок через запятую, каждая ужимается до <512×512.
// Путь ищем сначала в каталоге инструментов (worktree), затем в рабочем дереве приложения.
async function loadStyleRefs(styleRef, rootDir, log) {
  if (!styleRef) return [];
  const sharp = (await import('sharp')).default;
  const out = [];
  for (const ref of String(styleRef).split(',').map((s) => s.trim()).filter(Boolean)) {
    try {
      const candidates = isAbsolute(ref) ? [ref] : [join(root, ref), join(rootDir, ref)];
      const p = candidates.find((c) => existsSync(c));
      if (!p) throw new Error('файл не найден');
      const raw = readFileSync(p);
      const buf = await sharp(raw).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
      log(`образец стиля: ${ref} → ${buf.length}B (≤512px)`);
      out.push(buf);
      if (out.length >= 4) break;
    } catch (e) {
      log(`образец стиля ${ref} не загружен (${e.message})`);
    }
  }
  return out;
}

const fileOf = (p) => String(p).split('?')[0].split('/').pop().replace(/\.(svg|png|jpe?g)$/i, '');

// Сброс кэша браузера/прокси: после переделки поднимаем ?v=N в путях app.json
function bumpV(p) {
  if (typeof p !== 'string') return p;
  const base = p.split('?')[0];
  if (!IMG_EXT.test(base)) return p;
  const m = p.match(/[?&]v=(\d+)/);
  return m ? `${base}?v=${Number(m[1]) + 1}` : `${base}?v=2`;
}

// Сцена берётся из ТЕКСТА ШАГА (заголовок + описание), который видит ребёнок, —
// чтобы картинка точно соответствовала описанию (правка владельца).
function sceneFor(app, x) {
  if (typeof x.scene === 'string' && x.scene.trim()) return x.scene.trim();
  const title = x.title?.ru || x.title?.uk || x.title?.en || '';
  const text = x.text?.ru || x.text?.uk || x.text?.en || '';
  if (app.engine === 'missions') {
    // Прямую речь из описания («...») убираем: иначе модель рисует облачко с текстом
    const cleanText = String(text).replace(/«[^»]*»/g, '').replace(/\b\d{2,}\b/g, '').replace(/\s*:\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
    return `Иллюстрация к правилу «${title}»: ${cleanText} Покажи именно эту ситуацию в действии — с эмоциями и жестами по описанию, а не просто портрет. Главный герой — ребёнок 5–7 лет в центре кадра. Никаких зверей и животных на картинке — только ребёнок и, если сцена требует, один взрослый.`;
  }
  if (app.engine === 'quiz') return `Узнаваемая иллюстрация: ${x.options?.ru?.[x.correct] ?? x.id} — ${x.q?.ru ?? ''}`.trim();
  if (app.engine === 'reader') return `Узнаваемая иллюстрация к слову «${x.word?.ru ?? x.id}»: ${x.text?.ru ?? text}`.trim();
  if (app.engine === 'trainer') return `Иллюстрация к вопросу «${x.prompt?.ru ?? ''}»: ${x.sound?.ru ?? ''}`.trim();
  return `Узнаваемая иллюстрация: ${title || x.id}`;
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

// Перекодировка в НАСТОЯЩИЙ PNG без обрезки. Модель отдаёт JPEG;
// раньше урезание до 800×600 «обрезало» светофоры — теперь вписываем целиком.
async function encodePng(buf) {
  const sharp = (await import('sharp')).default;
  return sharp(buf)
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .png({ palette: true, quality: 80, compressionLevel: 9, effort: 7 })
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

const stepsLabel = (model) => (model === 'klein' ? '4 (фикс.)' : '8');

// Журнал: модель и seed каждой картинки (правка владельца: «писать в журнал»).
function journalLine(rootDir, fields) {
  const f = join(rootDir, 'factory', 'illustrations-journal.md');
  try {
    if (!existsSync(f)) {
      writeFileSync(f, '# Журнал генерации иллюстраций\n\nSeed — детерминированная метка генерации от «слаг + номер картинки» (у schnell API не принимает seed, у klein-4b передаётся и работает воспроизводимо).\n\n| дата | слаг | файл | модель | seed | шаги |\n|---|---|---|---|---|---|\n');
    }
    appendFileSync(f, `| ${new Date().toISOString().slice(0, 10)} | ${fields.join(' | ')} |\n`);
  } catch { /* журнал не критичен для генерации */ }
}

// Пробы: N картинок ОДНОЙ сцены в factory/probes — показать владельцу до массовой переделки.
export async function runProbes(opts, deps = {}) {
  const { slug, sceneId, count = 3, model = 'schnell', styleRef = null } = opts;
  const log = deps.log || ((m) => console.log(m));
  const genImage = deps.generateImageImpl || generateImage;
  const rootDir = deps.root || root;
  const app = JSON.parse(readFileSync(join(rootDir, 'apps', slug, 'app.json'), 'utf8'));
  const jobs = imageJobs(app, 'дружелюбный зверь-маскот');
  // --probe-scene принимает несколько id через запятую: по count картинок на каждую сцену
  const sceneIds = String(sceneId).split(',').map((s) => s.trim()).filter(Boolean);
  const style = loadStylePrompt();
  const refs = await loadStyleRefs(styleRef, rootDir, log);
  const outDir = join(rootDir, 'factory', 'probes');
  mkdirSync(outDir, { recursive: true });
  let created = 0;
  for (const sid of sceneIds) {
    const job = jobs.find((j) => j.id === sid);
    if (!job) throw new Error(`нет сцены «${sid}» в ${slug} (доступно: ${jobs.map((j) => j.id).join(', ')})`);
    const prompt = refLine(refs) + rasterPrompt(job.scene, app.palette || {}, style);
    for (let i = 1; i <= count; i++) {
      const seed = seedFor(slug, job.id, 'probe', i);
      const raw = await genImage(prompt, { env: deps.env, log, seed, model, refs });
      const png = await encodePng(raw);
      const errors = validatePngBuf(png);
      if (errors.length) throw new Error(`проба ${i}: ${errors.join('; ')}`);
      const name = `${slug}--${job.id}--${model}-v${i}--seed${seed}.png`;
      writeFileSync(join(outDir, name), png);
      journalLine(rootDir, [slug, `probes/${name}`, model === 'klein' ? MODEL_KLEIN : MODEL_NAME, String(seed), stepsLabel(model)]);
      log(`ПРОБА ${name} (${png.length}B)`);
      created++;
    }
  }
  return { created };
}

export async function refreshImages(opts, deps = {}) {
  const { slug, mascot = 'дружелюбный зверь-маскот', only = null, skip = [], force = false, model = 'schnell', styleRef = null } = opts;
  const log = deps.log || ((m) => console.log(m));
  const genImage = deps.generateImageImpl || generateImage;
  const rootDir = deps.root || root;
  if (!/^[a-z][a-z0-9-]{2,28}$/.test(slug)) throw new Error(`некорректный слаг: ${slug}`);
  const app = JSON.parse(readFileSync(join(rootDir, 'apps', slug, 'app.json'), 'utf8'));
  const out = join(rootDir, 'apps', slug, 'public', 'images', slug);
  mkdirSync(out, { recursive: true });
  const filter = only ? new Set(only) : null;
  const skipSet = new Set(skip); // утверждённые картинки (залиты копией пробы) — не переделывать
  const style = loadStylePrompt();
  const refs = await loadStyleRefs(styleRef, rootDir, log);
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
  const jobs = imageJobs(app, mascot);
  let created = 0;
  let quotaHit = false;
  const createdIds = new Set();
  for (let idx = 0; idx < jobs.length; idx++) {
    const job = jobs[idx];
    const num = idx + 1; // «номер картинки» — для детерминированного seed
    if (quotaHit) break;
    if (filter && !filter.has(job.id)) continue;
    if (skipSet.has(job.id)) { log(`пропуск ${job.id} — утверждённая картинка залита копией`); continue; }
    const file = join(out, `${job.id}.png`);
    if (doneIds.has(job.id) && existsSync(file)) { log(`пропуск ${job.id} — уже переделан`); continue; }
    let ok = false;
    let lastErr = '';
    let firstErr = '';
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      // Seed детерминирован от «слаг + номер картинки» (+ номер попытки при перегенерации)
      const seed = seedFor(slug, num, attempt);
      let prompt = refLine(refs) + rasterPrompt(job.scene, app.palette || {}, style);
      if (attempt > 1) {
        if (/сеть|недоступны|timeout|quota|429/i.test(lastErr)) await new Promise((r) => setTimeout(r, 8000));
        prompt += `\n\nПредыдущая картинка не прошла проверку (${lastErr}). Сделай иначе, сохранив тот же стиль и сцену.`;
      }
      try {
        const raw = await genImage(prompt, { env: deps.env, log, seed, model, refs });
        const png = await encodePng(raw);
        const errors = validatePngBuf(png);
        if (errors.length) { lastErr = errors.join('; '); continue; }
        writeFileSync(file, png);
        created++;
        createdIds.add(job.id);
        journalLine(rootDir, [slug, `${job.id}.png`, model === 'klein' ? MODEL_KLEIN : MODEL_NAME, String(seed), stepsLabel(model)]);
        log(`PNG ${job.id}.png (${png.length}B, seed=${seed})`);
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

  // Убираем осиротевшие файлы: на которые app.json не ссылается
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
    else if (argv[i] === '--skip') a.skip = (argv[++i] || '').split(',').filter(Boolean);
    else if (argv[i] === '--skip-qa') a.skipQa = true;
    else if (argv[i] === '--force') a.force = true;
    else if (argv[i] === '--root') a.root = argv[++i];
    else if (argv[i] === '--probe-scene') a.probeScene = argv[++i];
    else if (argv[i] === '--probes') a.probes = Number(argv[++i]) || 3;
    else if (argv[i] === '--model') a.model = argv[++i] === 'klein' ? 'klein' : 'schnell';
    else if (argv[i] === '--style-ref') a.styleRef = argv[++i];
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.slug) {
    console.error('usage: refresh-images.mjs --slug <slug> [--model schnell|klein] [--style-ref <картинка>] [--mascot "медвежонок"] [--only id1,id2] [--skip id1,id2] [--force] [--skip-qa] [--root <repo>] [--probe-scene <id> [--probes 3]]');
    process.exit(2);
  }
  const rootDir = a.root || root;
  if (a.probeScene) {
    await runProbes({ slug: a.slug, sceneId: a.probeScene, count: a.probes || 3, model: a.model, styleRef: a.styleRef }, { root: rootDir });
    console.log(`ГОТОВО: пробы сцены ${a.probeScene} (${a.model}) в factory/probes`);
    return;
  }
  const { created } = await refreshImages(
    { slug: a.slug, mascot: a.mascot, only: a.only, skip: a.skip, force: a.force, model: a.model, styleRef: a.styleRef },
    { root: rootDir }
  );
  console.log(`ГОТОВО: ${a.slug} — переделано картинок: ${created}`);
  if (!a.skipQa) {
    console.log('QA (включая сборку)…');
    execFileSync(process.execPath, [join(root, 'factory', 'qa.mjs'), '--app', join('apps', a.slug)], { stdio: 'inherit', cwd: rootDir });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
}
