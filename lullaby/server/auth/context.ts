// server/auth/context.ts — чтение сессионного контекста из запроса (PR-03).
import type { Pool } from 'pg';
import { findSession, parseCookies, SESSION_COOKIE, type SessionInfo } from './sessions';

export interface AuthContext {
  session: SessionInfo;
  parentId: string;
}

/** Возвращает контекст активной сессии или null. */
export async function getAuthContext(db: Pool, req: Request): Promise<AuthContext | null> {
  const cookies = parseCookies(req.headers.get('cookie'));
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = await findSession(db, token);
  if (!session) return null;
  return { session, parentId: session.parentId };
}
