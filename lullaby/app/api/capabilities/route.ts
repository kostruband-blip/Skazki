// app/api/capabilities/route.ts — GET: что реально подключено на сервере (только признаки, без секретов).
// Логика — в lib/capabilities.ts. Ответ не кэшируется: владелец мог только что добавить переменную.
import { capabilities } from '@/lib/capabilities';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return Response.json(capabilities(), { headers: { 'Cache-Control': 'no-store' } });
}
