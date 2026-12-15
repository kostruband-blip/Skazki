// POST /api/v1/payments/webhook — вход провайдера платежей (ЭТАП 8, api-contracts §6).
// Подпись обязательна (fail closed); идемпотентность по provider_event_id;
// 200 ТОЛЬКО после сохранения события. Повтор события — безопасен (upsert подписки).
import { getPaymentAdapter } from '../../../../../server/billing/payment-adapter';
import { handleWebhookEvent } from '../../../../../server/billing/payment-service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

const MAX_WEBHOOK_BYTES = 64 * 1024;

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const adapter = getPaymentAdapter();
  const raw = await req.text();
  if (raw.length > MAX_WEBHOOK_BYTES) return jsonError('validation', 'Слишком большой payload webhook.', 413);
  // Подпись сверяется по raw-телу ДО разбора JSON.
  if (!adapter.verifySignature(raw, req.headers.get(adapter.signatureHeader))) {
    return jsonError('auth', 'Подпись webhook не подтверждена.', 401);
  }
  const event = adapter.normalize(raw);
  if (!event) return jsonError('validation', 'Некорректный payload webhook.', 400);

  // Идемпотентность: сохраняем событие ДО обработки (контракт: 200 — после сохранения).
  const saved = await db.query(
    `INSERT INTO webhook_events (provider, provider_event_id, payload, status)
     VALUES ($1, $2, $3::jsonb, 'received')
     ON CONFLICT (provider, provider_event_id) DO NOTHING
     RETURNING id`,
    [adapter.name, event.providerEventId, raw],
  );
  let eventId: string;
  if (saved.rows.length) {
    eventId = String(saved.rows[0].id);
  } else {
    const existing = await db.query(
      `SELECT id, status FROM webhook_events WHERE provider = $1 AND provider_event_id = $2`,
      [adapter.name, event.providerEventId],
    );
    if (!existing.rows.length) return jsonError('internal', 'Событие webhook не сохранено.', 500);
    eventId = String(existing.rows[0].id);
    if (String(existing.rows[0].status) === 'processed') {
      // Повтор доставки уже обработанного события — безопасно подтверждаем.
      return jsonOk({ ok: true, duplicate: true });
    }
    // received/failed — повторная обработка (upsert подписки идемпотентен).
  }

  const result = await handleWebhookEvent(db, adapter.name, event);
  if (!result.ok) {
    await db.query(`UPDATE webhook_events SET status = 'failed', processed_at = now() WHERE id = $1`, [eventId]);
    return jsonError('validation', result.error, 400);
  }
  await db.query(`UPDATE webhook_events SET status = 'processed', processed_at = now() WHERE id = $1`, [eventId]);
  return jsonOk({ ok: true });
}
