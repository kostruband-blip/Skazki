#!/usr/bin/env node
// .github/scripts/sync_vercel_env.mjs — перенос секретов из GitHub в Vercel.
//
// Зачем: владелец завёл ключи в GitHub (Settings → Secrets and variables → Actions)
// и спросил, нельзя ли перенести их в Vercel. Напрямую нельзя — секреты GitHub
// устроены так, что прочитать их обратно не может никто, включая владельца. Значения
// недоступны ни в интерфейсе, ни по API. Поэтому перенос делает процесс ВНУТРИ
// репозитория: он запускается на машине GitHub Actions, где секреты временно
// доступны, и отправляет их прямо в Vercel.
//
// Безопасность:
//   • значения НИКОГДА не печатаются — в вывод попадают только имена переменных;
//   • в чат, в логи и в историю они не попадают;
//   • токен Vercel (VERCEL_TOKEN) владелец создаёт сам и кладёт в секреты GitHub.
//
// Использование:
//   VERCEL_TOKEN=... node .github/scripts/sync_vercel_env.mjs
// Переменные окружения:
//   VERCEL_TOKEN        обязателен — токен Vercel, созданный владельцем
//   VERCEL_PROJECT_ID   по умолчанию проект «Сонный Шёпот»
//   VERCEL_TEAM_ID      по умолчанию команда владельца
//   VERCEL_API_BASE     по умолчанию https://api.vercel.com (в тестах — поддельный)
//   SYNC_TARGETS        по умолчанию 'production,preview'
//   SYNC_EXTRA_PAIRS    'ИМЯ_В_VERCEL=ИМЯ_СЕКРЕТА,...' — дополнительные пары
//   SYNC_PLAIN          'ИМЯ=значение,...' — обычные, не секретные переменные

export const DEFAULT_PROJECT_ID = 'prj_gfHZzfueHlDBJ4BrtHgLCZD9AxDq';
export const DEFAULT_TEAM_ID = 'team_lyM7SquodjmSAIgQ0XkLkyDV';

/**
 * Что и куда переносим по умолчанию.
 * Слева — имя переменной, которое ждёт код сайта; справа — имя секрета в GitHub.
 */
export const PAIRS = [
  { vercel: 'CF_ACCOUNT_ID', from: 'CLOUDFLARE_ACCOUNT_ID' },
  { vercel: 'CF_AI_TOKEN', from: 'CLOUDFLARE_API_TOKEN' },
  { vercel: 'GEMINI_API_KEY', from: 'GEMINI_API_KEY' },
  { vercel: 'GEMINI_KEY_2', from: 'GEMINI_KEY_2' },
  // База данных (Neon): нужна для кэша обложек и аккаунтов. В коде она называется
  // DATABASE_URL, в секретах GitHub — NEON_DATABASE_URL, поэтому имя меняется.
  { vercel: 'DATABASE_URL', from: 'NEON_DATABASE_URL' },
];

const log = (line) => process.stdout.write(line + '\n');

/** Разбирает список пар 'A=B,C=D'. */
export function parsePairs(raw) {
  return (raw || '').split(',').map(s => s.trim()).filter(Boolean).map(item => {
    const [vercel, from] = item.split('=').map(x => (x || '').trim());
    return { vercel, from };
  }).filter(p => p.vercel && p.from);
}

/** Разбирает обычные переменные 'A=b,C=d'. */
export function parsePlain(raw) {
  return (raw || '').split(',').map(s => s.trim()).filter(Boolean).map(item => {
    const at = item.indexOf('=');
    if (at < 1) return null;
    return { vercel: item.slice(0, at).trim(), value: item.slice(at + 1).trim() };
  }).filter(p => p && p.vercel && p.value);
}

/** Запрос к API Vercel. Значение секрета в сообщения об ошибках не попадает. */
async function api(base, path, token, init = {}) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: res.status, ok: res.ok, body };
}

/**
 * Переносит секреты в Vercel.
 * Возвращает список результатов: { key, action } — action: created | updated | skipped | failed.
 * Значения в результат не включаются.
 */
export async function syncVercelEnv(env = process.env, fetchImpl = fetch) {
  const token = (env.VERCEL_TOKEN || '').trim();
  if (!token) throw new Error('VERCEL_TOKEN не задан. Владелец создаёт его на vercel.com/account/tokens и кладёт в секреты GitHub.');

  const base = (env.VERCEL_API_BASE || 'https://api.vercel.com').replace(/\/+$/, '');
  const projectId = (env.VERCEL_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const teamId = (env.VERCEL_TEAM_ID || DEFAULT_TEAM_ID).trim();
  const targets = (env.SYNC_TARGETS || 'production,preview').split(',').map(s => s.trim()).filter(Boolean);
  const query = `teamId=${encodeURIComponent(teamId)}`;

  const pairs = [...PAIRS, ...parsePairs(env.SYNC_EXTRA_PAIRS)];
  const plain = parsePlain(env.SYNC_PLAIN);
  // По умолчанию существующие переменные НЕ трогаем — чтобы не тратить лимит деплоев
  // Vercel (изменение env пересобирает сайт). Принудительное обновление — SYNC_OVERWRITE=1.
  const overwrite = (env.SYNC_OVERWRITE || '').trim() === '1';

  // существующие переменные проекта — чтобы не плодить дубликаты
  const listed = await api(base, `/v9/projects/${projectId}/env?${query}`, token);
  if (!listed.ok) throw new Error(`Не удалось получить список переменных проекта: HTTP ${listed.status}`);
  const existing = new Map();
  for (const item of (listed.body?.envs || [])) existing.set(item.key, item.id);

  const plan = [];
  for (const pair of pairs) {
    const value = (env[pair.from] || '').trim();
    if (!value) { plan.push({ key: pair.vercel, action: 'skipped', why: `секрет ${pair.from} не задан в GitHub` }); continue; }
    plan.push({ key: pair.vercel, value });
  }
  for (const item of plain) plan.push({ key: item.vercel, value: item.value });

  const results = [];
  for (const item of plan) {
    if (item.action === 'skipped') { results.push(item); continue; }
    const id = existing.get(item.key);
    if (id && !overwrite) { results.push({ key: item.key, action: 'skipped', why: 'уже есть в Vercel (SYNC_OVERWRITE=1 чтобы обновить)' }); continue; }
    const res = id
      ? await api(base, `/v9/projects/${projectId}/env/${id}?${query}`, token, { method: 'PATCH', body: JSON.stringify({ value: item.value, target: targets }) })
      : await api(base, `/v10/projects/${projectId}/env?${query}`, token, { method: 'POST', body: JSON.stringify({ key: item.key, value: item.value, target: targets, type: 'encrypted' }) });
    results.push({ key: item.key, action: res.ok ? (id ? 'updated' : 'created') : 'failed', status: res.status });
  }
  return results;
}

/** Человеческий отчёт — только имена, никаких значений. */
export function formatReport(results) {
  const words = { created: 'создана', updated: 'обновлена', skipped: 'пропущена', failed: 'ОШИБКА' };
  return results.map(r => `  ${r.key}: ${words[r.action] || r.action}${r.why ? ` — ${r.why}` : ''}${r.status && r.action === 'failed' ? ` (HTTP ${r.status})` : ''}`).join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  syncVercelEnv(process.env)
    .then(results => { log('Перенос переменных в Vercel:'); log(formatReport(results)); if (results.some(r => r.action === 'failed')) process.exitCode = 1; })
    .catch(error => { log('Ошибка: ' + error.message); process.exitCode = 1; });
}
