#!/usr/bin/env node
// QA-гейт «без затычек»: exit code != 0 при любой проблеме.
// Проверки: 1) заглушки во всех локалях 2) чистота языков 3) аудит иллюстраций 4) HTML+Метрика.
// Использование: node factory/qa.mjs --app apps/<slug> [--skip-build]
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { execFileSync } from 'node:child_process';

const STUB_PATS = [
  [/\blorem\b/i, 'lorem'], [/\bipsum\b/i, 'ipsum'], [/\btodo\b/i, 'TODO'], [/\bfixme\b/i, 'FIXME'],
  [/заглушк/i, 'заглушк'], [/coming soon/i, 'coming soon'], [/\bplaceholder\b/i, 'placeholder'],
  [/\bundefined\b/i, 'undefined'], [/\bNaN\b/, 'NaN'], [/\[object object\]/i, '[object Object]']
];
const RUSSIANISMS_UK = ['сказка', 'привет', 'ребёнок', 'ребенок', 'здравствуй', 'спасибо', 'пожалуйста', 'хорошо', 'добрый'];
const UK_LETTERS = /[іїєґ]/;
const FORBIDDEN_IN_HTML = ['fonts.googleapis', 'generativelanguage', 'openai.com', 'api.openai'];

export function findStubs(text) {
  const s = String(text);
  return STUB_PATS.filter(([re]) => re.test(s)).map(([, name]) => name);
}

function walkStrings(node, path, out) {
  if (typeof node === 'string') out.push({ path, value: node });
  else if (Array.isArray(node)) node.forEach((v, i) => walkStrings(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') Object.entries(node).forEach(([k, v]) => walkStrings(v, path ? `${path}.${k}` : k, out));
}

export function checkLocales(app) {
  const errors = [];
  const strings = [];
  walkStrings(app, '', strings);
  // структура ключей ru/uk/en одинакова для объектов-локалей
  const localeBlocks = [];
  const findBlocks = (node, path) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      const keys = Object.keys(node);
      if (keys.length === 3 && ['ru', 'uk', 'en'].every((l) => keys.includes(l))) localeBlocks.push({ path, node });
      Object.entries(node).forEach(([k, v]) => findBlocks(v, path ? `${path}.${k}` : k));
    } else if (Array.isArray(node)) node.forEach((v, i) => findBlocks(v, `${path}[${i}]`));
  };
  findBlocks(app, '');
  if (!localeBlocks.length) errors.push('app.json: не найдено ни одного блока локалей ru/uk/en');
  for (const { path, node } of localeBlocks) {
    for (const l of ['ru', 'uk', 'en']) {
      const v = node[l];
      if (typeof v === 'string') {
        if (!v.trim()) errors.push(`${path}.${l}: пустой перевод`);
      } else if (Array.isArray(v)) {
        if (!v.length || v.some((x) => typeof x !== 'string' || !x.trim())) errors.push(`${path}.${l}: пустой перевод в массиве`);
      } else {
        errors.push(`${path}.${l}: ожидалась строка или массив строк`);
      }
    }
  }
  const ukStrings = [];
  const findUk = (node, path) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      if (typeof node.uk === 'string') { ukStrings.push({ path: path + '.uk', value: node.uk }); return; }
      if (Array.isArray(node.uk)) {
        node.uk.forEach((v, i) => { if (typeof v === 'string') ukStrings.push({ path: `${path}.uk[${i}]`, value: v }); });
        return;
      }
      Object.entries(node).forEach(([k, v]) => findUk(v, path ? `${path}.${k}` : k));
    } else if (Array.isArray(node)) node.forEach((v, i) => findUk(v, `${path}[${i}]`));
  };
  findUk(app, '');
  const ukCorpus = ukStrings.map((s) => s.value).join(' ');
  if (!UK_LETTERS.test(ukCorpus)) errors.push('uk: в украинских текстах нет специфических букв (і/ї/є/ґ)');
  for (const { path, value } of ukStrings) {
    const low = value.toLowerCase();
    for (const w of RUSSIANISMS_UK) if (low.includes(w)) errors.push(`${path}: русизм «${w}» в украинском тексте`);
    if (findStubs(value).length) errors.push(`${path}: заглушка ${JSON.stringify(findStubs(value))}`);
  }
  for (const { path, value } of strings) {
    if (path.endsWith('.uk')) continue; // уже проверено выше
    const st = findStubs(value);
    if (st.length) errors.push(`${path}: заглушка ${JSON.stringify(st)}`);
    if (/\.ru\b|\.by\b/i.test(value)) errors.push(`${path}: ссылка на запрещённый домен .ru/.by`);
  }
  return errors;
}

export function xmlWellFormed(svg) {
  const tags = svg.match(/<\/?[a-zA-Z][^>]*>/g) || [];
  const stack = [];
  for (const tag of tags) {
    if (tag.startsWith('<?') || tag.startsWith('<!')) continue;
    const m = tag.match(/^<(\/)?([a-zA-Z][\w:-]*)/);
    if (!m) continue;
    const [, closing, name] = m;
    if (closing) { if (stack.pop() !== name) return false; }
    else if (!tag.endsWith('/>')) stack.push(name);
  }
  return stack.length === 0;
}

export function auditImage(file) {
  const errors = [];
  if (!existsSync(file)) return [`${basename(file)}: файл не существует`];
  const size = statSync(file).size;
  // Растровые иллюстрации (живописный стиль): PNG/JPEG
  if (/\.(png|jpe?g)$/i.test(basename(file))) {
    const buf = readFileSync(file);
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e;
    const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
    if (!isPng && !isJpg) errors.push(`${basename(file)}: не PNG/JPEG (битый файл)`);
    if (size < 10 * 1024) errors.push(`${basename(file)} размер ${size}B < 10KB (пустая картинка?)`);
    if (size > 1.5 * 1024 * 1024) errors.push(`${basename(file)} размер ${size}B > 1.5MB`);
    return errors;
  }
  if (size <= 500) errors.push(`${basename(file)} размер ${size}B ≤ 500B`);
  if (size > 25600) errors.push(`${basename(file)} размер ${size}B > 25KB`);
  const svg = readFileSync(file, 'utf8');
  if (!svg.includes('<svg')) errors.push(`${basename(file)}: нет <svg`);
  if (!svg.includes('viewBox')) errors.push(`${basename(file)}: нет viewBox`);
  if (!xmlWellFormed(svg)) errors.push(`${basename(file)}: XML не сбалансирован`);
  const prims = (svg.match(/<(path|circle|rect|ellipse|polygon|polyline|line)\b/g) || []).length;
  if (prims < 3) errors.push(`${basename(file)}: графических примитивов ${prims} < 3`);
  return errors;
}

function referencedImages(app) {
  const refs = new Set();
  const add = (v) => {
    if (typeof v !== 'string') return;
    const clean = v.split('?')[0]; // ?v=2 — сброс кэша браузера, файл один
    if (/\.(svg|png|jpe?g)$/i.test(clean)) refs.add(clean);
  };
  const walk = (node) => {
    if (typeof node === 'string') add(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') Object.values(node).forEach(walk);
  };
  walk(app.images); walk(app.steps || []); walk(app.items || []); walk(app.cards || []); walk(app.questions || []);
  walk(app.pro); walk(app.diploma);
  return [...refs];
}

export function auditImages(app, appDir) {
  const errors = [];
  const refs = referencedImages(app);
  if (refs.length < 12) errors.push(`иллюстраций привязано ${refs.length} < 12 (минимум фабрики)`);
  for (const rel of refs) {
    const file = join(appDir, 'public', rel.replace(/^\//, ''));
    errors.push(...auditImage(file));
  }
  return errors;
}

export function checkHtml(htmlFiles) {
  const errors = [];
  const langs = new Set();
  for (const { file, html } of htmlFiles) {
    const name = basename(file);
    for (const marker of ['mc.yandex.ru/metrika/tag.js', 'k.src=r']) {
      if (!html.includes(marker)) errors.push(`${name}: нет встроенного кода Метрики (${marker})`);
    }
    if (!/<title>[^<]{3,}<\/title>/.test(html)) errors.push(`${name}: нет <title>`);
    if (!/<meta name="description" content="[^"]{10,}"/.test(html)) errors.push(`${name}: нет meta description`);
    if (!/<link rel="canonical" href="https:\/\//.test(html)) errors.push(`${name}: нет абсолютного canonical`);
    for (const l of ['ru', 'uk', 'en']) {
      if (!new RegExp(`hreflang="${l}"`, 'i').test(html)) errors.push(`${name}: нет hreflang=${l}`);
    }
    const m = html.match(/<html lang="([a-z]+)"/);
    if (m) langs.add(m[1]);
    const visible = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ');
    const st = findStubs(visible);
    if (st.length) errors.push(`${name}: текст содержит заглушки ${JSON.stringify(st)}`);
    if (/ИИ/.test(visible) || /\bAI\b/.test(visible)) errors.push(`${name}: упоминание ИИ/AI в тексте`);
    for (const bad of FORBIDDEN_IN_HTML) if (html.includes(bad)) errors.push(`${name}: внешний ресурс ${bad}`);
  }
  for (const l of ['ru', 'uk', 'en']) if (!langs.has(l)) errors.push(`нет собранной страницы с lang="${l}"`);
  return errors;
}

function collectHtml(appDir) {
  const root = join(appDir, '.next', 'server', 'app');
  const out = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (e.endsWith('.html') && e !== '_not-found.html') out.push({ file: p, html: readFileSync(p, 'utf8') });
    }
  };
  walk(root);
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const appIdx = args.indexOf('--app');
  const appDir = appIdx >= 0 ? args[appIdx + 1] : null;
  const skipBuild = args.includes('--skip-build');
  if (!appDir) { console.error('usage: factory/qa.mjs --app apps/<slug> [--skip-build]'); process.exit(2); }
  const errors = [];
  const appPath = join(appDir, 'app.json');
  if (!existsSync(appPath)) { console.error(`QA FAIL: нет ${appPath}`); process.exit(1); }
  const app = JSON.parse(readFileSync(appPath, 'utf8'));
  if (app.slug !== basename(appDir)) errors.push(`app.json slug "${app.slug}" ≠ папка ${basename(appDir)}`);
  if (!['missions', 'reader', 'trainer', 'quiz'].includes(app.engine)) errors.push(`неизвестный engine "${app.engine}"`);
  if (!/^\d+-\d+$/.test(app.age || '')) errors.push(`некорректный возраст "${app.age}"`);

  errors.push(...checkLocales(app));
  errors.push(...auditImages(app, appDir));

  if (!skipBuild) {
    console.log('QA: next build…');
    try {
      execFileSync('npx', ['next', 'build'], { cwd: appDir, env: { ...process.env, METRIKA_ID: '199999999' }, stdio: 'inherit' });
    } catch { errors.push('next build: сборка провалена'); }
  }
  const htmlFiles = collectHtml(appDir);
  if (!htmlFiles.length) errors.push('собранный HTML не найден (.next/server/app)');
  else errors.push(...checkHtml(htmlFiles));

  if (errors.length) {
    console.error(`\nQA FAIL (${errors.length}):`);
    for (const e of errors) console.error('  - ' + e);
    process.exit(1);
  }
  console.log('QA PASS: заглушки, языки, иллюстрации, HTML+Метрика — ок');
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
