import crypto from 'node:crypto';
import { resolveClientIp } from './ip';
import { budgetMode, redisConfig, type BudgetDeps } from './budget';

// F-04: per-IP почасовые лимиты (атомарный ZSET в Redis) + обязательный Redis
// в production. In-memory режим — только dev/test. IP берётся из правого
// элемента X-Forwarded-For (его добавляет доверенный прокси), подмена
// клиентских заголовков не меняет идентичность (см. lib/ip.ts).
export type LimitDeps = BudgetDeps & { trustedProxyHops?: number };

const requests = new Map<string, number[]>();
export const RATE_LUA = `local now=tonumber(ARGV[1]); redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-3600000); if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[2]) then return 0 end; redis.call('ZADD',KEYS[1],now,ARGV[3]); redis.call('PEXPIRE',KEYS[1],3600000); return 1`;

export function resetRateLimitMemory() { requests.clear(); }

export async function allowRequest(req: Request, kind: 'story' | 'audio', deps: LimitDeps = {}): Promise<'ok' | 'limit' | 'unavailable'> {
  const env = deps.env || process.env;
  const now = (deps.now || Date.now)();
  const fetchImpl = deps.fetchImpl || fetch;
  const mode = budgetMode(env);
  if (mode === 'fail') return 'unavailable'; // production без Redis: платное блокируется
  const { ip } = resolveClientIp(req.headers, deps.trustedProxyHops ?? 1);
  const key = 'sleepy:' + kind + ':' + crypto.createHmac('sha256', env.RATE_LIMIT_SALT || env.OPENAI_API_KEY || 'demo').update(ip).digest('hex');
  const limit = kind === 'story' ? 8 : 12;
  if (mode === 'memory') {
    for (const [k, arr] of requests) if (!arr.some((t) => t > now - 3600000)) requests.delete(k);
    if (requests.size >= 10000 && !requests.has(key)) return 'unavailable';
    const arr = (requests.get(key) || []).filter((t) => t > now - 3600000);
    if (arr.length >= limit) return 'limit';
    arr.push(now); requests.set(key, arr);
    return 'ok';
  }
  const cfg = redisConfig(env)!;
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', RATE_LUA, '1', key, String(now), String(limit), crypto.randomUUID()]),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json() as { result?: number | string; error?: unknown };
    if (!res.ok || data.error) return 'unavailable';
    return Number(data.result) === 1 ? 'ok' : 'limit';
  } catch { return 'unavailable'; }
}
