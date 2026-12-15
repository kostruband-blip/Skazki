// F-04.2–F-04.5 / F-17: бюджет платных операций (символы + внешние вызовы + токены) в сутки.
// Резервирование атомарное (Lua в Redis / синхронная память в dev/test).
// В production без Redis — безопасный отказ ('unavailable'), НЕ fail-open.
// F-17: резерв получает id; settle(id) финализирует его РОВНО один раз (GETDEL):
// списывается фактическое использование (не больше резерва), излишек возвращается.
// Повторный settle/release невозможен — двойное освобождение исключено.
// Токены учитываются ОТДЕЛЬНО от символов (не смешиваются).
export type BudgetKind = 'story' | 'audio';
export type BudgetUsage = { calls: number; chars: number; tokens?: number };
export type BudgetResult = 'ok' | 'limit' | 'unavailable';
export type ReserveResult = { result: 'ok'; id: string } | { result: 'limit' | 'unavailable' };
export type BudgetDeps = {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: () => number;
};

const DEFAULTS: Record<BudgetKind, Required<BudgetUsage>> = {
  story: { calls: 150, chars: 500000, tokens: 600000 },
  audio: { calls: 200, chars: 300000, tokens: 0 },
};

export function budgetLimits(env: Record<string, string | undefined> = process.env) {
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d);
  return {
    story: {
      calls: num(env.BUDGET_STORY_CALLS_PER_DAY, DEFAULTS.story.calls),
      chars: num(env.BUDGET_STORY_CHARS_PER_DAY, DEFAULTS.story.chars),
      tokens: num(env.BUDGET_STORY_TOKENS_PER_DAY, DEFAULTS.story.tokens),
    },
    audio: {
      calls: num(env.BUDGET_TTS_CALLS_PER_DAY, DEFAULTS.audio.calls),
      chars: num(env.BUDGET_TTS_CHARS_PER_DAY, DEFAULTS.audio.chars),
      tokens: num(env.BUDGET_TTS_TOKENS_PER_DAY, DEFAULTS.audio.tokens),
    },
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

// --- Redis Lua (настоящие скрипты исполняются в интеграционных тестах) ---
// KEYS: 1=chars, 2=calls, 3=tokens, 4=запись резерва; ARGV: лимиты c/k/t, заявка a_c/a_k/a_t, ttl, payload резерва
export const RESERVE_LUA = `
local lc=tonumber(ARGV[1]);local lk=tonumber(ARGV[2]);local lt=tonumber(ARGV[3]);
local ac=tonumber(ARGV[4]);local ak=tonumber(ARGV[5]);local at=tonumber(ARGV[6]);local ttl=ARGV[7];
if ac<0 or ak<0 or at<0 then return -3 end
local c=tonumber(redis.call('GET',KEYS[1]) or '0');
local k=tonumber(redis.call('GET',KEYS[2]) or '0');
local t=tonumber(redis.call('GET',KEYS[3]) or '0');
if c+ac>lc then return -1 end
if k+ak>lk then return -2 end
if t+at>lt then return -4 end
if redis.call('EXISTS',KEYS[4])==1 then return -5 end
redis.call('SET',KEYS[4],ARGV[8],'EX',ttl)
redis.call('INCRBY',KEYS[1],ac);redis.call('INCRBY',KEYS[2],ak);redis.call('INCRBY',KEYS[3],at)
redis.call('EXPIRE',KEYS[1],ttl);redis.call('EXPIRE',KEYS[2],ttl);redis.call('EXPIRE',KEYS[3],ttl)
return 1`;

// SETTLE: запись резерва снимается GETDEL (ровно один раз); списывается фактическое
// использование (не больше резерва), излишек возвращается. Повторный вызов — no-op.
// KEYS: 1=запись резерва, 2=chars, 3=calls, 4=tokens; ARGV: использовано c/k/t
export const SETTLE_LUA = `
local v=redis.call('GETDEL',KEYS[1])
if not v then return 0 end
local rc,rk,rt=string.match(v,'^(%d+):(%d+):(%d+)$')
if not rc then return 0 end
local uc=math.min(tonumber(ARGV[1]),tonumber(rc))
local uk=math.min(tonumber(ARGV[2]),tonumber(rk))
local ut=math.min(tonumber(ARGV[3]),tonumber(rt))
redis.call('DECRBY',KEYS[2],tonumber(rc)-uc)
redis.call('DECRBY',KEYS[3],tonumber(rk)-uk)
redis.call('DECRBY',KEYS[4],tonumber(rt)-ut)
return 1`;

type MemResv = Required<BudgetUsage>;
const memory = new Map<string, Required<BudgetUsage>>();
const reservations = new Map<string, MemResv>();
export function resetBudgetMemory() { memory.clear(); reservations.clear(); }

function memorySlot(env: Record<string, string | undefined>, kind: BudgetKind, now: () => number) {
  const day = new Date(now()).toISOString().slice(0, 10);
  const key = `budget:${kind}:${day}`;
  for (const k of [...memory.keys()]) if (!k.endsWith(day)) memory.delete(k);
  let slot = memory.get(key);
  if (!slot) { slot = { calls: 0, chars: 0, tokens: 0 }; memory.set(key, slot); }
  return slot;
}

function keysFor(kind: BudgetKind, env: Record<string, string | undefined>, now: () => number) {
  const day = new Date(now()).toISOString().slice(0, 10);
  return [
    `sleepy:budget:${kind}:chars:${day}`,
    `sleepy:budget:${kind}:calls:${day}`,
    `sleepy:budget:${kind}:tokens:${day}`,
    `sleepy:budget:resv:${kind}:${day}`,
  ];
}

const idSafe = (id: string) => /^[A-Za-z0-9:_-]{1,80}$/.test(id);

export async function reserveBudget(kind: BudgetKind, usage: BudgetUsage, deps: BudgetDeps = {}): Promise<ReserveResult> {
  const env = deps.env || process.env;
  const now = deps.now || Date.now;
  const fetchImpl = deps.fetchImpl || fetch;
  const mode = budgetMode(env);
  if (mode === 'fail') return { result: 'unavailable' };
  const rawTokens = usage.tokens ?? 0;
  if (!Number.isFinite(usage.calls) || !Number.isFinite(usage.chars) || !Number.isFinite(rawTokens) || usage.calls < 0 || usage.chars < 0 || rawTokens < 0 || Math.floor(usage.calls) > 100 || Math.floor(usage.chars) > 20000 || Math.floor(rawTokens) > 40000) return { result: 'limit' };
  const tokens = Math.floor(rawTokens);
  const calls = Math.floor(usage.calls), chars = Math.floor(usage.chars);
  const lim = budgetLimits(env)[kind];
  const id = `r${now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
  if (mode === 'memory') {
    const slot = memorySlot(env, kind, now);
    if (slot.chars + chars > lim.chars || slot.calls + calls > lim.calls || slot.tokens + tokens > lim.tokens) return { result: 'limit' };
    slot.chars += chars; slot.calls += calls; slot.tokens += tokens;
    reservations.set(id, { calls, chars, tokens });
    return { result: 'ok', id };
  }
  const cfg = redisConfig(env)!;
  const [ck, kk, tk, rk] = keysFor(kind, env, now);
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', RESERVE_LUA, '4', ck, kk, tk, `${rk}:${id}`, String(lim.chars), String(lim.calls), String(lim.tokens), String(chars), String(calls), String(tokens), '172800', `${chars}:${calls}:${tokens}`]),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json() as { result?: number | string; error?: unknown };
    if (!res.ok || data.error) return { result: 'unavailable' };
    return Number(data.result) === 1 ? { result: 'ok', id } : { result: 'limit' };
  } catch { return { result: 'unavailable' }; }
}

// F-17: финализация резерва ровно один раз. used = фактическое использование
// (≤ зарезервированного); излишек возвращается. Повторный вызов — no-op.
// Ошибка Redis при settle не бросается: резерв остаётся удержанным (консервативно).
export async function settleBudget(kind: BudgetKind, id: string, used: BudgetUsage, deps: BudgetDeps = {}): Promise<'settled' | 'noop'> {
  const env = deps.env || process.env;
  const now = deps.now || Date.now;
  const fetchImpl = deps.fetchImpl || fetch;
  if (!idSafe(id)) return 'noop';
  const mode = budgetMode(env);
  const uc = Math.max(0, Math.floor(used.chars || 0));
  const uk = Math.max(0, Math.floor(used.calls || 0));
  const ut = Math.max(0, Math.floor(used.tokens || 0));
  if (mode === 'memory') {
    const r = reservations.get(id);
    if (!r) return 'noop';
    reservations.delete(id);
    const slot = memorySlot(env, kind, now);
    slot.chars = Math.max(0, slot.chars - (r.chars - Math.min(uc, r.chars)));
    slot.calls = Math.max(0, slot.calls - (r.calls - Math.min(uk, r.calls)));
    slot.tokens = Math.max(0, slot.tokens - (r.tokens - Math.min(ut, r.tokens)));
    return 'settled';
  }
  if (mode === 'fail') return 'noop';
  const cfg = redisConfig(env);
  if (!cfg) return 'noop';
  const [ck, kk, tk, rk] = keysFor(kind, env, now);
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', SETTLE_LUA, '4', `${rk}:${id}`, ck, kk, tk, String(uc), String(uk), String(ut)]),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json() as { result?: number | string; error?: unknown };
    return Number(data.result) === 1 ? 'settled' : 'noop';
  } catch { return 'noop'; }
}
