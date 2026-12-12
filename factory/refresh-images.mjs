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
// (старый русскоязычный конструктор промта удалён — см. buildPrompt/EN_SCENES)

// ── Промт по правилам FLUX (правка владельца, 2026-12-12): ТОЛЬКО английский,
// ТОЛЬКО позитивное описание (FLUX рисует то, что упомянуто, — даже после «не»),
// одно действие на картинку. Формула: стиль → герой+действие → окружение → цвета/качество.
const STYLE_BLOCK = "Classic children's storybook illustration, hand-painted watercolor and gouache, visible brush strokes and textured paper.";
const FOOTER_BLOCK = 'Rich vibrant colors, expressive facial features, clean composition, plain empty corners, no text.';

// Английские описания ОДНОГО действия для шагов (сцены строятся из текста шага,
// но переводятся в одно конкретное действие; никаких отрицаний и вторых сюжетов).
const EN_SCENES = {
  // safekids: маскот — белка; переделка mascot-celebrate (белка без ног -> ноги и ступни видны целиком)
    'safekids:mascot-celebrate': 'Full body of a cute red squirrel mascot with natural fluffy orange-red fur and ONE single big bushy tail, standing upright on green grass in a sunny park, both short hind legs and two little feet clearly visible below the belly on the grass, both front paws raised up in joyful celebration, colorful confetti falling around, huge happy open smile.',
  // chtenie «Читаю по слогам: первые слова»: маскот — лисёнок
    'chtenie-po-sloham-pervye-slo:mascot-celebrate': 'A cute little red fox with ONE big fluffy tail with a white tip, standing upright and celebrating with both front paws raised among colorful falling stars and confetti, a huge joyful open smile, festive bright background.',
  'img-bunny': 'A cute white bunny with long soft ears and a small pink nose, sitting upright on green grass in a sunny meadow with colorful flowers, fluffy tail visible, bright cheerful day.',
  'img-panda': 'A cute giant panda cub sitting and munching a green bamboo stalk with both paws, black and white fluffy fur, bamboo grove with soft green leaves, bright cheerful day.',
  'img-pony': 'A cute small brown pony with a soft cream mane standing on a green meadow with colorful flowers, full body with all four legs visible, a few soft clouds in the bright sky.',
  'img-rainbow': 'A big bright rainbow with clear red orange yellow green blue and violet bands arching across a fresh blue sky after rain, green meadow with colorful flowers below, small white clouds.',
  'img-robot': 'A cute friendly toy robot with a round head, big round eyes and a smiling metal face, standing full body on a green meadow with colorful flowers, arms relaxed at its sides, bright cheerful day.',
  'img-water': 'A clear blue mountain stream with water flowing gently over smooth stones between green grassy banks and colorful wildflowers, sunlight sparkling on the water, bright cheerful day.',
  'img-winter': 'A cozy winter scene with a small wooden house with a snow-covered roof, soft white snow on pine trees and on the ground, gentle snowflakes falling from a pale blue winter sky.',
  // stepread «Читаю по слогам»: маскот — сова, крылья по бокам без рук
  'stepread:hero-mascot': 'A cute little owl with big round curious eyes, soft cream and brown feathers and a small orange beak, standing full body on a thick green tree branch and lifting one soft feathered wing high in a cheerful greeting, its wing tip a smooth fan of rounded feathers, sunny garden with colorful flowers and green leaves.',
  'stepread:mascot-joy': 'A cute little owl with big round eyes, soft cream and brown feathers and a small orange beak, jumping joyfully from a green tree branch with both soft feathered wings raised up in the air, a happy open smile, colorful leaves and a bright blue sky.',
  'stepread:mascot-support': 'A cute little owl with big round eyes, soft cream and brown feathers and a small orange beak, sitting on a thick green tree branch and spreading both soft feathered wings wide in a warm friendly gesture, kind smiling face, sunny garden with colorful flowers.',
  'stepread:mascot-celebrate': 'A cute little owl with big round eyes, soft cream and brown feathers and a small orange beak, celebrating with both soft feathered wings raised high among colorful falling stars and confetti, a huge joyful open smile, festive bright background.',
  'stepread:pro-card': 'A cute little owl with big round eyes, soft cream and brown feathers and a small orange beak, standing beside a happy little boy on green grass under a big friendly tree, soft feathered wings folded neatly on both sides of its body, a big red gift box with a golden ribbon on the grass between them, colorful flowers and a soft sunny sky.',
  'img-mama': 'A kind smiling young mother in her thirties, a grown-up woman with warm brown hair in a soft bun, wearing a soft green dress, standing full body in a sunny garden with colorful flowers, both hands relaxed at her sides, warm happy face, bright cheerful day.',
  'img-papa': 'A kind smiling father with short dark hair and a blue shirt and brown trousers, standing full body in a sunny garden with colorful flowers, both hands relaxed at his sides, warm happy face, bright cheerful day.',
  'stepread:img-cat': 'A fluffy ginger cat sitting on a wooden porch step in a sunny garden, tail curled neatly around its front paws, green eyes and a small pink nose, colorful flowers nearby, bright cheerful day.',
  'stepread:img-hen': 'A fluffy brown hen standing on green grass at a sunny farmyard, red comb and a small yellow beak, a red barn softly blurred behind, colorful wildflowers nearby, warm morning light.',
  'stepread:img-dog': 'A friendly brown and white puppy sitting on green grass in a sunny garden, happy face with floppy ears, tail curled beside its paws, colorful flowers nearby, bright cheerful day.',
  'stepread:img-moon': 'A big glowing yellow crescent moon in a deep blue starry night sky above a quiet village with small houses with warm glowing windows and dark green trees, soft peaceful light.',
  'stepread:img-tree': 'A big beautiful apple tree with a thick brown trunk and lush green leaves and red apples among the branches, standing on green grass in a sunny meadow with colorful flowers, bright cheerful day.',
  'stepread:img-apple': 'One small realistic red apple with smooth glossy red skin, a short brown stem and one green leaf, sitting near the middle of a very wide wooden table that fills the lower half of the frame, the apple small against the broad tabletop, soft warm light and a plain pale wall behind.',
  'step-road': 'A cheerful 6-year-old child walking across a wide white zebra crosswalk on a city street, glancing at a pedestrian traffic light standing on the sidewalk corner beside the road with its pole fixed on the pavement, showing a red standing person pictogram at the top and a glowing green walking person pictogram at the bottom, trees and colorful houses along the street, bright sunny day.',
  'step-stranger': 'A 6-year-old child with a serious determined face and a closed mouth stepping back from an unfamiliar adult holding out a wrapped gift box, pushing the gift away with one open hand palm forward in a firm refusal gesture, shoulders pulled back, sunny sidewalk with green trees, brave and cautious.',
  'step-home': 'A cheerful 6-year-old child standing in the center of a cozy, brightly lit home living room, stepping back at a safe distance from a wall electrical outlet mounted on the wall, holding one hand up in a friendly stop gesture and smiling knowingly. Warm wooden floor, colorful rug, potted green houseplant, soft sunlight from a window.',
  'step-store': 'A calm 6-year-old child standing still in the middle of a wide aisle in a big bright supermarket, tall shelves with colorful food boxes and fruit stretching far into the distance, ceiling lights overhead, the child waiting bravely in place.',
  'step-water': 'A 6-year-old child in a bright swimsuit and a yellow life vest standing safely at the sandy edge of a blue lake, a smiling parent standing right beside the child, green trees and warm summer sunlight.',
  'step-emergency': 'A calm, brave 6-year-old child standing in a bright green park and talking on a smartphone held to the ear, calling for help, a friendly adult rescue worker in a red helmet arriving beside the child, sunny day.',
  'img-traffic-light': 'A large friendly traffic light on a metal pole beside the sidewalk at a zebra crossing, exactly two glowing pictogram windows on its face: one red standing person at the top and one green walking person below it, wide white zebra stripes painted across the road from one sidewalk to the other, a 6-year-old boy smiling on the sidewalk, trees and houses, bright sunny day, storybook watercolor illustration with soft outlines, warm cheerful colors, paper texture, gentle soft lighting.',
  'img-red-and-green': 'A 6-year-old child stepping onto a white zebra crosswalk with confidence and smiling, one hand pointing at a pedestrian traffic light, fully visible, showing a red standing person pictogram above and a glowing green walking person pictogram below, city street with trees, bright sunny day.',
  // zooquiz — узнаваемые животные для вопросов викторины
  'img-elephant': 'A friendly gray elephant standing on the African savanna and smiling gently, big floppy ears and a long curved trunk, a few flat-topped acacia trees and golden grass around, bright blue sky with soft clouds, warm sunlight.',
  'img-fish': 'A cheerful orange fish swimming in clear blue water, green seaweed and colorful round pebbles at the bottom, small bubbles rising to the surface, sunlight rays coming from above, lively and bright.',
  'img-hen': 'One single happy brown hen with a red comb standing proudly beside a straw nest with three white eggs, her whole body clearly separate and complete, a red wooden barn and a fence behind, green grass and tiny flowers, bright sunny day.',
  'img-cow': 'A friendly black and white cow standing on a green meadow with its head raised and mouth open mooing, a wooden fence and colorful flowers around, bright blue sky with soft clouds.',
  'img-bigsmall': 'A huge gray elephant standing next to a tiny little gray mouse on golden savanna grass, the elephant looking down kindly at the mouse, the huge and tiny size difference clearly visible, bright sunny day.',
  'img-forest': 'A gray wolf standing among tall green pine trees in a dense forest, ferns and small mushrooms on the mossy ground, soft sunbeams shining through the trees, a calm friendly look.',
  // наклейка-листик (zooquiz и др.) — переопределяет медаль из базового набора
  'sticker-leaf': 'A cheerful glossy reward sticker shaped like a bright green maple leaf with visible veins and a thin white sticker border, fresh vivid colors, against a plain bright background.',
  // soundplay «Звуки и буквы» — звери издают свои звуки
  'img-cat': 'A cute orange kitten sitting on a cozy windowsill and opening its mouth to meow with a happy face, one front paw raised, a green potted plant nearby, soft warm light.',
  'img-dog': 'A happy little brown and white puppy standing on green grass and barking bravely with its mouth open and ears up, a red ball beside it, bright sunny day.',
  'img-duck': 'A cheerful yellow duck standing at the edge of a small blue pond and quacking with its orange beak open, green reeds and tiny water ripples, bright sunny day.',
  'img-horse': 'A beautiful brown horse standing on a green meadow with its head raised and mouth open neighing, a long flowing mane, wooden fence and trees behind, bright sunny day.',
  'img-rooster': 'A proud colorful rooster standing on a wooden fence and crowing with its beak open in the morning, red comb and golden tail feathers, a farm with a red barn behind, warm morning light.',
  'img-sheep': 'A fluffy white sheep standing alone on a green meadow and bleating with its mouth open, soft curly wool, a low stone wall and rolling green hills behind, bright cloudy sky.',
  'img-bear': 'A big friendly brown bear standing in a green forest and calling out with its mouth open, tall pine trees and berry bushes around, soft daylight through the trees.',
  // soundplay: попугай — везде зелёные крылья, никаких рук
  'soundplay:hero-mascot': 'A cheerful green parrot standing full body on a green meadow with colorful flowers, both sides have green feathered wings, one green wing raised in a friendly wave, a small red beak and bright curious eyes, soft forest background.',
  'soundplay:mascot-joy': 'A cheerful green parrot with a small bright red beak and rosy cheeks, jumping joyfully with both green feathered wings raised up in the air, a happy open smile, green meadow with colorful flowers and a bright blue sky.',
  'soundplay:mascot-support': 'A cheerful green parrot sitting on green grass with colorful flowers and spreading both green feathered wings wide in a warm friendly gesture, a kind happy face with a small red beak.',
  'soundplay:mascot-celebrate': 'A cheerful green parrot celebrating with both green feathered wings raised high among colorful falling stars and confetti, a huge joyful open smile showing a small bright red beak, festive bright background.',
  'soundplay:pro-card': 'A cheerful green parrot with a small red beak, bright curious eyes and green feathered wings folded neatly on both sides of its body, standing beside a happy little boy on a green meadow, a big red gift box with a golden ribbon on the grass between them, colorful flowers and a soft sunny sky.',
  'img-zebra-crossing': 'A 6-year-old child walking across wide white zebra stripes painted on dark asphalt at a pedestrian crosswalk, a car slowing to a gentle stop before the crosswalk, sunny street with trees and houses, the child smiling confidently.',
  'img-hold-hands': 'A 6-year-old child walking hand in hand with a smiling mother along a sidewalk beside a road, both looking ahead happily, green trees and a wooden fence, warm sunny day.',
  'img-look-around': 'A 6-year-old child standing at the edge of a white zebra crosswalk and turning the head to look carefully to the left, one foot forward, cars waiting quietly behind the crosswalk, trees and houses, bright day.',
  'img-safe-walk': 'A cheerful 6-year-old child walking confidently along a sunny sidewalk and waving one hand happily, a green park with a playground behind and a white zebra crosswalk nearby, bright joyful day.'
};

// Сборка промта: стиль в начале → сцена (одно действие) → финал про цвета/качество.
// Запросов на одну картинку всегда ровно один — иначе сюжеты смешиваются (зебра в магазине).
function buildPrompt(scene, refs) {
  const ref = refs && refs.length ? 'Match the painting style of the attached reference images. ' : '';
  return `${ref}${STYLE_BLOCK} ${scene} ${FOOTER_BLOCK}`;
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

// Очередь переделки (дозаливка после исчерпания квоты): id из файла регенерируются
// принудительно. Файл живёт в ветке кода; воркфлоу фиксирует его изменения после прогона.
function loadQueue(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) || {}; } catch { return {}; }
}
function saveQueue(file, q) {
  writeFileSync(file, `${JSON.stringify(q, null, 2)}\n`);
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
function sceneFor(app, x, id) {
  // Готовое английское описание одного действия — приоритет (правило FLUX: 1 сюжет на картинку)
  const en = EN_SCENES[`${app.slug}:${id}`] || EN_SCENES[id] || EN_SCENES[`${app.slug}:${x.id}`] || EN_SCENES[x.id];
  if (en) return en;
  if (typeof x.scene === 'string' && x.scene.trim()) return x.scene.trim();
  const title = x.title?.ru || x.title?.uk || x.title?.en || '';
  const text = x.text?.ru || x.text?.uk || x.text?.en || '';
  if (app.engine === 'missions') {
    // Прямую речь из описания («...») убираем: иначе модель рисует облачко с текстом
    const cleanText = String(text).replace(/«[^»]*»/g, '').replace(/\b\d{2,}\b/g, '').replace(/\s*:\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
    return `Иллюстрация к правилу «${title}»: ${cleanText} Покажи именно эту ситуацию в действии — с эмоциями и жестами по описанию, а не просто портрет. Главный герой — ребёнок 5–7 лет в центре кадра. Если правило что-то запрещает — покажи жест «стоп/нельзя» и безопасное расстояние, а не запретный предмет в руках. Даже если в описании упомянуты номера телефонов — рисуй звонок или просьбу о помощи, а не цифры, табло и вывески. Никаких зверей и животных на картинке — только ребёнок и, если сцена требует, один взрослый.`;
  }
  if (app.engine === 'quiz') return `Узнаваемая иллюстрация: ${x.options?.ru?.[x.correct] ?? x.id} — ${x.q?.ru ?? ''}`.trim();
  if (app.engine === 'reader') return `Узнаваемая иллюстрация к слову «${x.word?.ru ?? x.id}»: ${x.text?.ru ?? text}`.trim();
  if (app.engine === 'trainer') return `Иллюстрация к вопросу «${x.prompt?.ru ?? ''}»: ${x.sound?.ru ?? ''}`.trim();
  return `Узнаваемая иллюстрация: ${title || x.id}`;
}

function imageJobs(app, mascot) {
  const im = app.images || {};
  const base = [
    [im.mascot, `The main mascot of this children's app (${mascot}), standing full body and waving one paw in a friendly hello, cheerful smiling face, green forest lawn with colorful flowers`],
    [im.joy, `The mascot of this children's app (${mascot}) jumping joyfully with both paws up in the air, big happy smile, green meadow with colorful flowers and a bright sky`],
    [im.support, `The mascot of this children's app (${mascot}) sitting and giving a warm thumbs-up with one paw, kind reassuring smile, cozy green meadow with flowers`],
    [im.celebrate, `The mascot of this children's app (${mascot}) celebrating with both paws raised among colorful falling confetti, huge joyful smile, festive bright background`],
    [im.pro, `A cheerful 6-year-old child standing on the left and waving one hand happily, and the mascot of this app (${mascot}) standing on the right on all four paws with its whole body fully visible from ears to the tip of its tail, waving one paw, a small gift box with a bright ribbon and a golden star on top on the grass in front of them, green lawn with small flowers and a plain bright sky`],
    [app.diploma && app.diploma.image, 'A proud and joyful 6-year-old child with a wide happy smile, holding up high an open rolled diploma scroll tied with colorful ribbons and a smooth shiny gold medal with a plain blank face, cozy bright room with soft warm light'],
    [im.sticker, 'A gold award medal with a bright five-pointed star in the center and a colorful ribbon, glossy and smooth, against a plain bright background']
  ];
  const jobs = [];
  const seen = new Set();
  for (const [file, scene] of base) {
    if (!file) continue;
    const id = fileOf(file);
    if (seen.has(id)) continue;
    seen.add(id);
    jobs.push({ id, scene: EN_SCENES[`${app.slug}:${id}`] || EN_SCENES[id] || (app.imageScenes && app.imageScenes[id]) || scene });
  }
  const key = { missions: 'steps', reader: 'items', trainer: 'cards', quiz: 'questions' }[app.engine];
  if (!key) throw new Error(`неизвестный движок: ${app.engine}`);
  for (const x of app[key] || []) {
    // Имя файла берём из app.json (у ручных приложений свои имена: img-elephant, step-road)
    const id = x.image ? fileOf(x.image) : `img-${x.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    jobs.push({ id, scene: sceneFor(app, x, id) });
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
  const jobs = imageJobs(app, 'a friendly animal mascot character');
  // --probe-scene принимает несколько id через запятую: по count картинок на каждую сцену
  const sceneIds = String(sceneId).split(',').map((s) => s.trim()).filter(Boolean);
  const refs = await loadStyleRefs(styleRef, rootDir, log);
  const outDir = join(rootDir, 'factory', 'probes');
  mkdirSync(outDir, { recursive: true });
  let created = 0;
  for (const sid of sceneIds) {
    const job = jobs.find((j) => j.id === sid);
    if (!job) throw new Error(`нет сцены «${sid}» в ${slug} (доступно: ${jobs.map((j) => j.id).join(', ')})`);
    const prompt = buildPrompt(job.scene, refs);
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
  const { slug, mascot = 'a friendly animal mascot character', only = null, skip = [], force = false, model = 'schnell', styleRef = null } = opts;
  const log = deps.log || ((m) => console.log(m));
  const genImage = deps.generateImageImpl || generateImage;
  const rootDir = deps.root || root;
  if (!/^[a-z][a-z0-9-]{2,28}$/.test(slug)) throw new Error(`некорректный слаг: ${slug}`);
  const app = JSON.parse(readFileSync(join(rootDir, 'apps', slug, 'app.json'), 'utf8'));
  const out = join(rootDir, 'apps', slug, 'public', 'images', slug);
  mkdirSync(out, { recursive: true });
  const filter = only ? new Set(only) : null;
  const skipSet = new Set(skip); // утверждённые картинки (залиты копией пробы) — не переделывать
  const refs = await loadStyleRefs(styleRef, rootDir, log);
  // Очередь переделки: эти id переделываются принудительно, даже если уже готовы (дозаливка после квоты)
  const queueFile = join(root, 'factory', 'regen-queue.json');
  const queue = loadQueue(queueFile);
  const queueIds = new Set(queue[slug] || []);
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
    if (filter && !filter.has(job.id) && !queueIds.has(job.id)) continue;
    if (skipSet.has(job.id)) { log(`пропуск ${job.id} — утверждённая картинка залита копией`); continue; }
    const file = join(out, `${job.id}.png`);
    if (!queueIds.has(job.id) && doneIds.has(job.id) && existsSync(file)) { log(`пропуск ${job.id} — уже переделан`); continue; }
    let ok = false;
    let lastErr = '';
    let firstErr = '';
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      // Seed детерминирован от «слаг + номер картинки» (+ номер попытки при перегенерации)
      const seed = seedFor(slug, num, attempt);
      let prompt = buildPrompt(job.scene, refs);
      if (attempt > 1) {
        if (/сеть|недоступны|timeout|quota|429/i.test(lastErr)) await new Promise((r) => setTimeout(r, 8000));
        prompt += ' The previous picture had technical issues; paint the same scene again in the same style.';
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
  // Очередь переделки: обработанные id убираем (при квоте — только реально созданные)
  if (queueIds.size) {
    if (quotaHit) queue[slug] = (queue[slug] || []).filter((id) => !createdIds.has(id));
    else delete queue[slug];
    saveQueue(queueFile, queue);
    log(`очередь переделки обновлена: ${JSON.stringify(queue)}`);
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
