// app/api/generate-cover/route.ts — обложка сказки бесплатным генератором изображений.
//
// Отдельный роут (F-27: /api/generate-story и его модули не изменяются, здесь они
// только используются: lib/guard.ts, lib/ip.ts, lib/budget.ts — импорт без правок).
//
// Правила безопасности и экономии:
//  - в провайдер уходят ТОЛЬКО значения каталога (мир/герой/друг), без детских данных
//    (см. lib/cover-prompt.ts);
//  - генератор выключен по умолчанию: без IMAGE_GEN_MODE=cloudflare и ключей
//    внешних вызовов НЕТ, ответ — {fallback:true, reason:'disabled'} и остаётся
//    готовая обложка public/worlds/*.jpg;
//  - кэш по ключу промпта: одинаковое сочетание генерируется один раз на всех;
//  - жёсткая квота (дневная на сервис + часовая на IP) — бесплатный тариф провайдера
//    никогда не превышается, платным он стать не может;
//  - любая ошибка возвращается ЯВНО (reason), интерфейс при этом не ломается.
import { NextResponse } from 'next/server';
import { guardBodySize, parseJsonBody } from '@/lib/guard';
import { buildCoverPrompt, coverCacheKey } from '@/lib/cover-prompt';
import { resolveCoverProvider } from '@/lib/cover-provider';
import { reserveCoverGeneration } from '@/lib/cover-quota';
import { getDb } from '@/server/db/pool';
import { findCover, saveCover } from '@/server/covers/service';

export const maxDuration = 60;

type CoverResponse = {
  coverUrl: string | null;
  cached?: boolean;
  fallback?: boolean;
  reason?: 'disabled' | 'quota' | 'storage_unavailable' | 'provider_error' | 'timeout' | 'bad_image';
};

const fallback = (reason: CoverResponse['reason']): Response =>
  NextResponse.json({ coverUrl: null, fallback: true, reason } satisfies CoverResponse);

export async function POST(req: Request): Promise<Response> {
  try {
    // 1) потоковое чтение тела с лимитом → разбор JSON (как в остальных платных роутах)
    const sized = await guardBodySize(req, 2048);
    if (!sized.ok) return NextResponse.json({ error: sized.error }, { status: sized.status });
    const parsed = parseJsonBody<Record<string, unknown>>(sized.raw);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    // 2) промпт строится только из каталога; неизвестный мир → 400 (клиент не должен так слать)
    const input = parsed.body as { world?: unknown; hero?: unknown; friend?: unknown };
    const built = buildCoverPrompt(input);
    if (!built) return NextResponse.json({ error: 'Проверьте параметры обложки.' }, { status: 400 });

    // 3) генератор выключен или не настроен → внешних вызовов нет, остаётся готовая обложка
    const provider = resolveCoverProvider(process.env);
    if (!provider) return fallback('disabled');

    const key = await coverCacheKey(built.prompt);
    const db = getDb();

    // 4) кэш: обложка уже сгенерирована — отдаём её, дневной лимит не тратится
    if (db) {
      try {
        const hit = await findCover(db, key);
        if (hit) return NextResponse.json({ coverUrl: `/api/cover/${key}`, cached: true } satisfies CoverResponse);
      } catch { /* БД недоступна — идём дальше, внизу будет честный отказ */ }
    } else {
      // без БД обложку негде хранить постоянным образом (на Vercel ФС эфемерна)
      return fallback('storage_unavailable');
    }

    // 5) квота: дневной предел сервиса + часовой предел на IP
    const quota = await reserveCoverGeneration(req);
    if (quota !== 'ok') return fallback('quota');

    // 6) собственно генерация (ровно один внешний вызов, без повторов)
    const gen = await provider.generate(built.prompt);
    if (!gen.ok) return fallback(gen.reason === 'not_configured' ? 'disabled' : gen.reason);

    // 7) сохранение в кэш; если сохранить не удалось — обложку не показываем (честный отказ)
    try {
      const saved = await saveCover(db, key, gen.bytes, gen.contentType);
      if (!saved.stored) return fallback('bad_image');
    } catch {
      return fallback('storage_unavailable');
    }
    return NextResponse.json({ coverUrl: `/api/cover/${key}` } satisfies CoverResponse);
  } catch {
    return fallback('provider_error');
  }
}
