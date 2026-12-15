// F-04.2–F-04.5: бюджет платных операций (символы + внешние вызовы) в сутки.
// Резервирование атомарное (Lua в Redis / синхронная память в dev/test).
// В production без Redis — безопасный отказ ('unavailable'), НЕ fail-open.
export type BudgetKind = 'story' | 'audio';
export type BudgetUsage = { calls: number; chars: number };
export type BudgetResult = 'ok' | 'limit' | 'unavailable';
export type BudgetDeps = {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: () => number;
};

const DEFAULTS: Record<BudgetKind, BudgetUsage> = {
  story: { calls: 150, chars: 500000 },
  audio: { calls: 200, chars: 300000 },
};

export function budgetLimits(env: Record<string, string | undefined> = process.env) {
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d);
  return {
    story: { calls: num(env.BUDGET_STORY_CALLS_PER_DAY, DEFAULTS.story.calls), chars: num(env.BUDGET_STORY_CHARS_PER_DAY, DEFAULTS.story.chars) },
    audio: { calls: num(env.BUDGET_TTS_CALLS_PER_DAY, DEFAULTS.audio.calls), chars: num(env.BUDGET_TTS_CHARS_PER_DAY, DEFAULTS.audio.chars) },
  };
}

export function redisConfig(env: Record<string, string | undefined>) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export function isProduction(env: Record<string, string | undefined>) {
  return env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production';
}

// 'redis' — общий учёт; 'memory' — только dev/test; 'fail' — production без Redis (всё блокируется)
export function budgetMode(env: Record<string, string | undefined>): 'redis' | 'memory' | 'fail' {
  const forced = env.RATE_LIMIT_MODE;
  const prod = isProduction(env);
  if (forced === 'memory' && !prod) return 'memory';
  if (redisConfig(env)) return 'redis';
  return prod ? 'fail' : 'memory';
}

const RESERVE_LUA = `
local c=tonumber(redis.call('GET',KEYS[1]) or '0');local k=tonumber(redis.call('GET',KEYS[2]) or '0');
local ac=tonumber(ARGV[1]);local ak=tonumber(ARGV[2]);local lc=tonumber(ARGV[3]);local lk=tonumber(ARGV[4]);local ttl=ARGV[5];
if ac<0 or ak<0 then return -3 end
if c+ac>lc then return -1 end
if k+ak>lk then return -2 end
redis.call('INCRBY',KEYS[1],ac);redis.call('INCRBY',KEYS[2],ak);
if c==0 then redis.call('EXPIRE',KEYS[1],ttl) end
if k==0 then redis.call('EXPIRE',KEYS[2],ttl) end
return 1`;
const RELEASE_LUA = `
for i=1,2 do
 local v=redis.call('INCRBY',KEYS[i],-tonumber(ARGV[i]));
 if v<0 then redis.call('SET',KEYS[i],'0') end
end
return 1`;

const memory = new Map<string, { c: number; k: number }>();
export function resetBudgetMemory() { memory.clear(); }

function memorySlot(env: Record<string, string | undefined>, kind: BudgetKind, now: () => number) {
  const day = new Date(now()).toISOString().slice(0, 10);
  const key = `budget:${kind}:${day}`;
  for (const k of [...memory.keys()]) if (!k.endsWith(day)) memory.delete(k);
  let slot = memory.get(key);
  if (!slot) { slot = { c: 0, k: 0 }; memory.set(key, slot); }
  return slot;
}

function keysFor(kind: BudgetKind, env: Record<string, string | undefined>, now: () => number) {
  const day = new Date(now()).toISOString().slice(0, 10);
  return [`sleepy:budget:${kind}:chars:${day}`, `sleepy:budget:${kind}:calls:${day}`];
}

export async function reserveBudget(kind: BudgetKind, usage: BudgetUsage, deps: BudgetDeps = {}): Promise<BudgetResult> {
  const env = deps.env || process.env;
  const now = deps.now || Date.now;
  const fetchImpl = deps.fetchImpl || fetch;
  const mode = budgetMode(env);
  if (mode === 'fail') return 'unavailable';
  if (!Number.isFinite(usage.calls) || !Number.isFinite(usage.chars) || usage.calls < 0 || usage.chars < 0 || Math.floor(usage.calls) > 100 || Math.floor(usage.chars) > 20000) return 'limit';
  const calls = Math.floor(usage.calls), chars = Math.floor(usage.chars);
  const lim = budgetLimits(env)[kind];
  if (mode === 'memory') {
    const slot = memorySlot(env, kind, now);
    if (slot.c + chars > lim.chars || slot.k + calls > lim.calls) return 'limit';
    slot.c += chars; slot.k += calls;
    return 'ok';
  }
  const cfg = redisConfig(env)!;
  const [ck, kk] = keysFor(kind, env, now);
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', RESERVE_LUA, '2', ck, kk, String(chars), String(calls), String(lim.chars), String(lim.calls), '172800']),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json() as { result?: number | string; error?: unknown };
    if (!res.ok || data.error) return 'unavailable';
    return Number(data.result) === 1 ? 'ok' : 'limit';
  } catch { return 'unavailable'; }
}

// Частичное освобождение: списываем только реально отправленные вызовы/символы.
export async function releaseBudget(kind: BudgetKind, usage: BudgetUsage, deps: BudgetDeps = {}): Promise<void> {
  const env = deps.env || process.env;
  const now = deps.now || Date.now;
  const fetchImpl = deps.fetchImpl || fetch;
  const mode = budgetMode(env);
  const calls = Math.max(0, Math.floor(usage.calls)), chars = Math.max(0, Math.floor(usage.chars));
  if (mode === 'memory') {
    const slot = memorySlot(env, kind, now);
    slot.c = Math.max(0, slot.c - chars); slot.k = Math.max(0, slot.k - calls);
    return;
  }
  if (mode === 'fail') return;
  const cfg = redisConfig(env);
  if (!cfg) return;
  const [ck, kk] = keysFor(kind, env, now);
  try {
    await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', RELEASE_LUA, '2', ck, kk, String(chars), String(calls)]),
      signal: AbortSignal.timeout(3000),
    });
  } catch { /* best-effort: консервативная модель — пересбор не критичен */ }
}
