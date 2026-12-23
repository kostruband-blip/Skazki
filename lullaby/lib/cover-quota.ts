// lib/cover-quota.ts — квота генерации обложек.
//
// Генерация обложек БЕСПЛАТНАЯ, но у бесплатного тарифа провайдера есть дневной
// потолок. Наша задача — НИКОГДА его не превысить, иначе запрос стал бы платным или
// отклонялся бы провайдером. Поэтому:
//  - жёсткий дневной предел на ВЕСЬ сервис (по умолчанию 40 — ниже бесплатного
//    потолка Cloudflare ≈57 картинок/день);
//  - часовой предел на IP (по умолчанию 6) — один посетитель не выбирает дневной
//    лимит остальных;
//  - production без Redis = генерация выключена ('unavailable'), а НЕ «открыто»:
//    при отказе остаются готовые обложки public/worlds/*.jpg.
//
// Модули бюджета/лимитов (lib/budget.ts, lib/rate-limit.ts) НЕ изменяются (F-27):
// отсюда импортируются budgetMode/redisConfig, а Lua-скрипт и ключи здесь свои,
// с отдельным пространством имён sleepy:cover:*.
import crypto from 'node:crypto';
import { resolveClientIp } from './ip';
import { budgetMode, redisConfig, type BudgetDeps } from './budget';

export type CoverQuotaResult = 'ok' | 'daily_limit' | 'ip_limit' | 'unavailable';
type Env = Record<string, string | undefined>;

export type CoverQuotaDeps = BudgetDeps & { trustedProxyHops?: number };

export const DEFAULT_DAILY_LIMIT = 40;
export const DEFAULT_IP_HOURLY_LIMIT = 6;

const num = (v: string | undefined, d: number, max: number) => {
  const n = v && Number.isFinite(Number(v)) ? Math.floor(Number(v)) : d;
  return n > 0 ? Math.min(n, max) : d;
};

/** Дневной предел генераций на весь сервис (IMAGE_GEN_DAILY_LIMIT, по умолчанию 40). */
export function coverDailyLimit(env: Env = process.env): number {
  return num(env.IMAGE_GEN_DAILY_LIMIT, DEFAULT_DAILY_LIMIT, 500);
}

/** Часовой предел генераций на один IP (IMAGE_GEN_PER_IP_PER_HOUR, по умолчанию 6). */
export function coverIpHourlyLimit(env: Env = process.env): number {
  return num(env.IMAGE_GEN_PER_IP_PER_HOUR, DEFAULT_IP_HOURLY_LIMIT, 100);
}

// Атомарно: проверка дневного счётчика и часового окна по IP, затем учёт.
// KEYS: 1=счётчик за сутки, 2=ZSET обращений IP; ARGV: дневной предел, now(ms),
// часовой предел, член ZSET, ttl(сек). Возврат: 1 ок, -1 дневной предел, -2 предел IP.
export const COVER_QUOTA_LUA = `
local d=tonumber(redis.call('GET',KEYS[1]) or '0');
if d+1>tonumber(ARGV[1]) then return -1 end
local now=tonumber(ARGV[2]);
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now-3600000);
if redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[3]) then return -2 end
redis.call('ZADD',KEYS[2],now,ARGV[4]);
redis.call('PEXPIRE',KEYS[2],3600000);
redis.call('INCRBY',KEYS[1],1);
redis.call('EXPIRE',KEYS[1],tonumber(ARGV[5]));
return 1`;

const memory = { daily: new Map<string, number>(), ips: new Map<string, number[]>() };
export function resetCoverQuotaMemory() { memory.daily.clear(); memory.ips.clear(); }

export async function reserveCoverGeneration(req: Request, deps: CoverQuotaDeps = {}): Promise<CoverQuotaResult> {
  const env = deps.env || process.env;
  const now = (deps.now || Date.now)();
  const fetchImpl = deps.fetchImpl || fetch;
  const mode = budgetMode(env);
  if (mode === 'fail') return 'unavailable'; // production без Redis: генерация выключена
  const dailyLimit = coverDailyLimit(env);
  const ipLimit = coverIpHourlyLimit(env);
  const { ip } = resolveClientIp(req.headers, deps.trustedProxyHops ?? 1);
  const ipKey = 'sleepy:cover:ip:' + crypto.createHmac('sha256', env.RATE_LIMIT_SALT || 'cover').update(ip).digest('hex');
  const day = new Date(now).toISOString().slice(0, 10);
  const dailyKey = `sleepy:cover:day:${day}`;

  if (mode === 'memory') {
    for (const k of [...memory.daily.keys()]) if (!k.endsWith(day)) memory.daily.delete(k);
    for (const [k, arr] of memory.ips) if (!arr.some((t) => t > now - 3600000)) memory.ips.delete(k);
    const usedToday = memory.daily.get(dailyKey) || 0;
    if (usedToday + 1 > dailyLimit) return 'daily_limit';
    const hits = (memory.ips.get(ipKey) || []).filter((t) => t > now - 3600000);
    if (hits.length >= ipLimit) return 'ip_limit';
    if (memory.ips.size >= 10000 && !memory.ips.has(ipKey)) return 'unavailable';
    hits.push(now); memory.ips.set(ipKey, hits);
    memory.daily.set(dailyKey, usedToday + 1);
    return 'ok';
  }

  const cfg = redisConfig(env)!;
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', COVER_QUOTA_LUA, '2', dailyKey, ipKey, String(dailyLimit), String(now), String(ipLimit), crypto.randomUUID(), '172800']),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json() as { result?: number | string; error?: unknown };
    if (!res.ok || data.error) return 'unavailable';
    const n = Number(data.result);
    return n === 1 ? 'ok' : n === -1 ? 'daily_limit' : n === -2 ? 'ip_limit' : 'unavailable';
  } catch { return 'unavailable'; }
}
