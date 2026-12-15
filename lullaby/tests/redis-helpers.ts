// Общие хелперы интеграционных Redis-тестов: минимальный RESP-клиент и
// HTTP→RESP мост в формате Upstash REST (для реального кода lib/budget, lib/rate-limit).
import http from 'node:http';
import net from 'node:net';

export function respEncode(args: string[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const a of args) { const b = Buffer.from(a); parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n')); }
  return Buffer.concat(parts);
}

// Полный парсер RESP: :int, +simple, -err, $bulk, *array (рекурсивно)
export function parseResp(buf: string): { value: unknown; rest: string } | null {
  if (!buf) return null;
  const t = buf[0];
  const nl = buf.indexOf('\r\n');
  if (t === ':' || t === '+' || t === '-') {
    if (nl < 0) return null;
    const head = buf.slice(1, nl);
    const rest = buf.slice(nl + 2);
    if (t === ':') return { value: parseInt(head, 10), rest };
    if (t === '+') return { value: head, rest };
    return { value: new Error(head), rest };
  }
  if (t === '$') {
    if (nl < 0) return null;
    const len = parseInt(buf.slice(1, nl), 10);
    if (len < 0) return { value: null, rest: buf.slice(nl + 2) };
    if (buf.length < nl + 2 + len + 2) return null;
    return { value: buf.slice(nl + 2, nl + 2 + len), rest: buf.slice(nl + 2 + len + 2) };
  }
  if (t === '*') {
    if (nl < 0) return null;
    const count = parseInt(buf.slice(1, nl), 10);
    if (count < 0) return { value: null, rest: buf.slice(nl + 2) };
    let rest = buf.slice(nl + 2);
    const arr: unknown[] = [];
    for (let i = 0; i < count; i++) {
      const p = parseResp(rest);
      if (!p) return null;
      arr.push(p.value);
      rest = p.rest;
    }
    return { value: arr, rest };
  }
  return null;
}

export function redisCommand(port: number, args: string[], timeoutMs = 5000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port }, () => { sock.write(respEncode(args)); });
    const timer = setTimeout(() => { sock.destroy(); reject(new Error('redis command timeout')); }, timeoutMs);
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString();
      const parsed = parseResp(buf);
      if (!parsed) return;
      clearTimeout(timer);
      sock.end();
      if (parsed.value instanceof Error) reject(parsed.value);
      else resolve(parsed.value);
    });
    sock.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

export type Bridge = { port: number; close: () => void; fail: (v: boolean) => void };

// HTTP→RESP мост: POST JSON-массив команды → настоящий Redis (формат Upstash REST)
export function startBridge(redisPort: number): Promise<Bridge> {
  let failing = false;
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (failing) { res.writeHead(500); res.end('{"error":"redis down"}'); return; }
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
    server.listen(0, '127.0.0.1', () => resolve({
      port: (server.address() as net.AddressInfo).port,
      close: () => server.close(),
      fail: (v: boolean) => { failing = v; },
    }));
  });
}
