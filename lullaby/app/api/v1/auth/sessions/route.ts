// GET /api/v1/auth/sessions — список активных сессий (PR-03).
import { getAuthContext } from '../../../../../server/auth/context';
import { listSessions } from '../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const sessions = await listSessions(db, ctx.parentId);
  return jsonOk({
    sessions: sessions.map((s) => ({
      id: s.id,
      user_agent: s.userAgent,
      created_at: s.createdAt.toISOString(),
      expires_at: s.expiresAt.toISOString(),
      current: s.id === ctx.session.id,
    })),
  });
}
