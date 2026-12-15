#!/usr/bin/env node
// scripts/load-check.mjs — лёгкая нагрузочная проверка (ЭТАП 13, MASTER §13).
// Назначение: быстрая проверка «нет 5xx, латентность адекватная» на локальном/стейдж
// сервере. Это НЕ полное нагрузочное тестирование (см. docs/launch-runbook.md §4).
// Без платных сервисов и внешних сетей: работает только с указанным URL.
//
// Использование:
//   node scripts/load-check.mjs --url http://localhost:3000 --requests 200 --concurrency 8
// Ожидаемые статусы: страницы 200; API без сессии 401 (не ошибка).
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000' },
    requests: { type: 'string', default: '200' },
    concurrency: { type: 'string', default: '8' },
  },
});

const BASE = args.url.replace(/\/$/, '');
const TOTAL = Number(args.requests);
const CONCURRENCY = Number(args.concurrency);

// [path, method, expected statuses]
// API без сессии: 401; без DATABASE_URL (local mode): 503 — штатное поведение, не ошибка.
const TARGETS = [
  ['/', 'GET', [200]],
  ['/account', 'GET', [200]],
  ['/admin', 'GET', [200]],
  ['/api/v1/entitlements', 'GET', [401, 200, 503]],
  ['/api/v1/family/export', 'GET', [401, 200, 503]],
];

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function one(path, method, expected) {
  const t0 = performance.now();
  try {
    const res = await fetch(BASE + path, { method, redirect: 'manual' });
    const ms = performance.now() - t0;
    return { ok: expected.includes(res.status), status: res.status, ms };
  } catch (err) {
    return { ok: false, status: 0, ms: performance.now() - t0, error: String(err?.cause?.code ?? err?.message ?? err) };
  }
}

async function main() {
  console.log(`load-check: ${BASE} — ${TOTAL} запросов, параллельность ${CONCURRENCY}`);
  const results = new Map(); // path -> {latencies:[], errors:[], statuses:{}}
  const queue = [];
  for (let i = 0; i < TOTAL; i++) {
    const target = TARGETS[i % TARGETS.length];
    queue.push(target);
  }

  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const [path, method, expected] = queue.shift();
      const r = await one(path, method, expected);
      const rec = results.get(path) ?? { latencies: [], errors: 0, statuses: {} };
      rec.latencies.push(r.ms);
      rec.statuses[r.status] = (rec.statuses[r.status] ?? 0) + 1;
      if (!r.ok) {
        rec.errors++;
        if (r.error) rec.lastError = r.error;
      }
      results.set(path, rec);
    }
  });

  const t0 = performance.now();
  await Promise.all(workers);
  const totalMs = performance.now() - t0;

  let totalErrors = 0;
  const report = {};
  for (const [path, rec] of results) {
    const sorted = [...rec.latencies].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    totalErrors += rec.errors;
    report[path] = {
      requests: rec.latencies.length,
      statuses: rec.statuses,
      errors: rec.errors,
      p50_ms: Number(p50.toFixed(1)),
      p95_ms: Number(p95.toFixed(1)),
      ...(rec.lastError ? { last_error: rec.lastError } : {}),
    };
    console.log(
      `${path.padEnd(28)} n=${String(rec.latencies.length).padEnd(4)} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms ` +
      `ошибок=${rec.errors} статусы=${JSON.stringify(rec.statuses)}`,
    );
  }
  const rps = (TOTAL / (totalMs / 1000)).toFixed(1);
  console.log(`Итого: ${TOTAL} запросов за ${(totalMs / 1000).toFixed(2)} с (${rps} req/s), ошибок: ${totalErrors}`);
  console.log('SUMMARY_JSON: ' + JSON.stringify({ base: BASE, requests: TOTAL, concurrency: CONCURRENCY, wall_s: Number((totalMs / 1000).toFixed(2)), rps: Number(rps), total_errors: totalErrors, endpoints: report }));
  process.exit(totalErrors > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('load-check ошибка:', err);
  process.exit(1);
});
