#!/usr/bin/env node
// Запрос доступных моделей Gemini → классификация (текст / картинки) → общий стек
// (factory/.cache/models.json, TTL 6 ч). Запуск: node factory/stacks.mjs
import { refreshStacks } from './gemini.mjs';

// console.info из web/lib/models.js пишет в stdout и портил JSON — глушим на время запроса
const origInfo = console.info;
console.info = () => {};
let stacks;
try {
  stacks = await refreshStacks(process.env);
} catch (e) {
  console.info = origInfo;
  console.error('FAIL: ' + e.message);
  process.exit(1);
}
console.info = origInfo;
console.log(JSON.stringify(stacks, null, 2));
