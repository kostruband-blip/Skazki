// server/auth/http.ts — HTTP-обвязка auth-роутов (единый формат ошибок, api-contracts.md §1).
import { getDb } from '../db/pool';
import type { Pool } from 'pg';

export function jsonError(code: string, message: string, status: number): Response {
  return Response.json({ error: { code, message } }, { status });
}

export function jsonOk(data: Record<string, unknown> = {}, init: ResponseInit = {}): Response {
  return Response.json(data, init);
}

/** Собирает заголовки с несколькими Set-Cookie (append надёжнее склейки через запятую). */
export function cookiesHeaders(...cookies: string[]): Headers {
  const headers = new Headers();
  for (const c of cookies) headers.append('set-cookie', c);
  return headers;
}

/** Возвращает pool или null → роут отвечает 503 (local mode: БД не настроена). */
export function requireDb(): Pool | Response {
  const db = getDb();
  return db ?? jsonError('internal', 'База данных не настроена: работа с аккаунтами недоступна.', 503);
}

export function isDb(x: Pool | Response): x is Pool {
  return !(x instanceof Response);
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function clientIp(req: Request): string {
  // Для троттлинга входа: правый доверенный элемент X-Forwarded-For (как lib/ip.ts)
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const parts = fwd.split(',').map((s) => s.trim()).filter(Boolean);
    const idx = Math.max(0, parts.length - Math.max(1, hops));
    return parts[idx] ?? 'unknown';
  }
  return req.headers.get('x-real-ip') ?? 'unknown';
}
