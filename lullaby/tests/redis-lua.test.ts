import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { reserveBudget, releaseBudget } from '../lib/budget';

// F-04.3/аудит: реальное исполнение Lua-скриптов в НАСТОЯЩЕМ Redis и
// конкурентное резервирование. Тест поднимает HTTP→RESP мост в формате
// Upstash REST и прогоняет НАСТОЯЩИЙ код budget.ts (reserveBudget/releaseBudget)
// против настоящего redis-server. Запуск: REDIS_URL=redis://127.0.0.1:6379 npm run test:redis
const REDIS_URL = process.env.REDIS_URL;
const skip = REDIS_URL ? false : 'требуется REDIS_URL (настоящий Redis)';

// --- минимальный RESP-клиент ---
function respEncode(args: string[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const a of args) { const b = Buffer.from(a); parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n')); }
  return Buffer.concat(parts);
}

function redisCommand(port: number, args: string[]): Promise<number | string | null> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port }, () => { sock.write(respEncode(args)); });
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const s = buf.toString();
      if (s.startsWith(':')) { sock.end(); resolve(parseInt(s.slice(1), 10)); }
      else if (s.startsWith('$')) { sock.end(); const nl = s.indexOf('\r\n'); const len = parseInt(s.slice(1, nl), 10); resolve(len < 0 ? null : s.slice(nl + 2, nl + 2 + len)); }
      else if (s.startsWith('+')) { sock.end(); resolve(s.slice(1).trim()); }
      else if (s.startsWith('-')) { sock.end(); reject(new Error(s.slice(1).trim())); }
    });
    sock.on('error', reject);
  });
}

// --- HTTP→RESP мост (формат Upstash REST: POST JSON-массив команды) ---
function startBridge(redisPort: number): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; if (body.length > 65536) req.destroy(); });
      req.on('end', async () => {
        try {
          const cmd = JSON.parse(body) as string[];
          const result = await redisCommand(redisPort, cmd);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result }));
        } catch (e) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String((e as Error).message || e) }));
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() }));
  });
}

async function withRealRedis(fn: (env: Record<string, string | undefined>, redisPort: number) => Promise<void>, redisPort: number) {
  const bridge = await startBridge(redisPort);
  const env = {
    NODE_ENV: 'test',
    KV_REST_API_URL: `http://127.0.0.1:${bridge.port}`,
    KV_REST_API_TOKEN: 'test-token',
    BUDGET_STORY_CALLS_PER_DAY: '10',
    BUDGET_STORY_CHARS_PER_DAY: '100000',
    BUDGET_TTS_CALLS_PER_DAY: '10',
    BUDGET_TTS_CHARS_PER_DAY: '100000',
    RATE_LIMIT_SALT: 'test',
  };
  try { await fn(env, redisPort); } finally { bridge.close(); }
}

const redisPort = REDIS_URL ? Number(new URL(REDIS_URL).port || 6379) : 0;
const today = () => new Date().toISOString().slice(0, 10);
const keySet = ['sleepy:budget:story:chars', 'sleepy:budget:story:calls', 'sleepy:budget:audio:chars', 'sleepy:budget:audio:calls'].map((k) => `${k}:${today()}`);

test('настоящий Redis: Lua-резерв/освобождение работают по-настоящему', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
    assert.equal(await reserveBudget('story', { calls: 1, chars: 100 }, { env }), 'ok');
    assert.equal(await reserveBudget('story', { calls: 20, chars: 10 }, { env }), 'limit'); // лимит вызовов (20 > 10 в день)
    await releaseBudget('story', { calls: 1, chars: 50 }, { env });
    assert.equal(await reserveBudget('story', { calls: 1, chars: 50 }, { env }), 'ok');
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
  }, redisPort);
});

test('настоящий Redis: отрицательная заявка отклоняется Lua (-3 → limit)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
    assert.equal(await reserveBudget('story', { calls: -1, chars: 10 }, { env }), 'limit');
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
  }, redisPort);
});

test('настоящий Redis: 20 параллельных резервов при бюджете 10 — ровно 10 проходят (атомарность Lua)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
    const results = await Promise.all(
      Array(20).fill(0).map(() => reserveBudget('story', { calls: 1, chars: 10 }, { env })),
    );
    assert.equal(results.filter((r) => r === 'ok').length, 10);
    assert.equal(results.filter((r) => r === 'limit').length, 10);
    const used = await redisCommand(port, ['GET', `sleepy:budget:story:calls:${today()}`]);
    assert.equal(Number(used), 10); // ровно 10 списано — без двойного/потерянного учёта
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
  }, redisPort);
});

test('настоящий Redis: бюджет символов тоже атомарен (параллели не обходят остаток)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
    const results = await Promise.all(
      Array(25).fill(0).map(() => reserveBudget('audio', { calls: 0, chars: 20000 }, { env })), // 100000/20000 → ровно 5
    );
    assert.equal(results.filter((r) => r === 'ok').length, 5);
    for (const k of keySet) await redisCommand(port, ['DEL', k]);
  }, redisPort);
});
