#!/usr/bin/env node
// Запрос доступных моделей Gemini → классификация (текст / картинки) → общий стек
// (factory/.cache/models.json, TTL 6 ч). Запуск: node factory/stacks.mjs
import { refreshStacks } from './gemini.mjs';

try {
  const stacks = await refreshStacks(process.env);
  console.log(JSON.stringify(stacks, null, 2));
} catch (e) {
  console.error('FAIL: ' + e.message);
  process.exit(1);
}
