#!/usr/bin/env node
// Ручная векторная графика (без Gemini): рендерит scene-модули в public/images/<slug>/.
// Использование: node appkit/tools/render-scenes.mjs <slug>
import { writeFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const slug = process.argv[2];
if (!slug) { console.error('usage: render-scenes.mjs <slug>'); process.exit(1); }
const mod = await import(`./scenes/${slug}.mjs`);
const scenes = mod.default;
const outDir = join(root, 'apps', slug, 'public', 'images', slug);
mkdirSync(outDir, { recursive: true });

const PRIM = /<(path|circle|rect|ellipse|polygon|polyline|line|g)\b/g;
let fail = 0;
for (const s of scenes) {
  const body = Array.isArray(s.body) ? s.body.join('\n') : s.body;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" role="img" aria-label="${s.id}">\n${body}\n</svg>\n`;
  const file = join(outDir, `${s.id}.svg`);
  writeFileSync(file, svg);
  const size = statSync(file).size;
  const prims = (svg.match(PRIM) || []).length;
  const ok = size > 500 && size <= 25600 && svg.includes('<svg') && svg.includes('viewBox') && prims >= 3;
  console.log(`${ok ? 'OK ' : 'FAIL'} ${s.id}.svg ${size}B primitives=${prims}`);
  if (!ok) fail++;
}
process.exit(fail ? 1 : 0);
