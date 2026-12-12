#!/usr/bin/env node
// Разовая диагностика image-API: список моделей + проба :generateContent и :predict.
// Ничего не пишет в репозиторий. Вывод → stdout (воркфлоу публикует как notice).
import { keysFromEnv } from './gemini.mjs';

const API = 'https://generativelanguage.googleapis.com/v1beta/';
const keys = keysFromEnv(process.env);
if (!keys.length) { console.log('нет ключей'); process.exit(0); }
const key = keys[0];

// 1) список моделей
let models = [];
try {
  const res = await fetch(`${API}models?pageSize=200&key=${key}`);
  const body = await res.json();
  models = body.models || [];
  console.log(`HTTP /models: ${res.status}, всего моделей: ${models.length}`);
} catch (e) { console.log('/models ошибка: ' + e.message); }

const imgs = models.filter((m) => /image|imagen|banana/i.test(m.name) || (m.supportedGenerationMethods || []).includes('generateImage'));
console.log('IMAGE-МОДЕЛИ:');
for (const m of imgs) {
  console.log(`  ${m.name} → methods: ${(m.supportedGenerationMethods || []).join(',')}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function probeGenerateContent(model) {
  try {
  const res = await fetch(`${API}models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: 'a red apple on a table, simple test' }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'], temperature: 0.5 }
    })
  });
  const t = await res.text();
  let msg = t.slice(0, 300);
  try { const j = JSON.parse(t); msg = (j.error?.message || t).slice(0, 300); } catch {}
  console.log(`generateContent(${model}) → HTTP ${res.status}: ${msg}`);
  } catch (e) { console.log(`generateContent(${model}) → исключение: ${e.message}`); }
}

async function probePredict(model) {
  try {
  const res = await fetch(`${API}models/${model}:predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      instances: [{ prompt: 'a red apple on a table, simple test' }],
      parameters: { sampleCount: 1 }
    })
  });
  const t = await res.text();
  let msg = t.slice(0, 300);
  try { const j = JSON.parse(t); msg = (j.error?.message || t).slice(0, 300); } catch {}
  console.log(`predict(${model}) → HTTP ${res.status}: ${msg}`);
  } catch (e) { console.log(`predict(${model}) → исключение: ${e.message}`); }
}

// 2) проба первой generateContent-модели
const gc = imgs.find((m) => (m.supportedGenerationMethods || []).includes('generateContent'));
if (gc) { await probeGenerateContent(gc.name.replace(/^models\//, '')); await sleep(8000); }

// 3) проба imagen/:predict моделей (если есть)
const preds = imgs.filter((m) => (m.supportedGenerationMethods || []).includes('predict'));
if (!preds.length) console.log('predict-моделей (imagen) в списке НЕТ');
for (const m of preds.slice(0, 3)) {
  await probePredict(m.name.replace(/^models\//, ''));
  await sleep(8000);
}
console.log('ПРОБА ЗАВЕРШЕНА');
