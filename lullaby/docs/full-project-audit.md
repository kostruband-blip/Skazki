# Полный аудит проекта «Сонный шёпот» (TASK 0 — Final Re-Audit)

Дата: 2026-12-15 · Верификация TASK 0.1: 2026-12-15
HEAD SHA: `f118b68579ca022d4d8bb49646f7d631da7ef6cc` · main: `7d4a3b5a6fe7b8fd9c9583ab05a3a4089328fd34`
ВСЕ результаты тестов ниже получены заново на HEAD `f118b685` (не на предыдущих коммитах).
Ветка: `arena/5346ed6a-skazki` · PR: #63 (OPEN, MERGEABLE) · main: `7d4a3b5a` (Merge PR #62)

Обозначения статусов: **DONE** — реализовано и покрыто тестами · **PARTIAL** — работает частично ·
**MISSING** — отсутствует · **NEEDS VERIFICATION** — требует проверки вне среды (браузер/production).
UI-заготовка без серверного механизма помечена явно (правило «не имитировать готовность»).

## 0. Состояние репозитория и CI

| Параметр | Значение |
|---|---|
| HEAD SHA | `f118b68579ca022d4d8bb49646f7d631da7ef6cc` (проверен повторно) |
| В main слито | PR #62 (ранняя часть ветки: каталог, кэш, редизайн 2.0, генератор) |
| Не в main | **28 коммитов** (PR #63): **64 файла**, +10 594/−1 094 — аудиты F-01…F-27, фазы UI 3–6, workflow, тесты, документация TASK 0 |
| CI на HEAD | **зелёный на HEAD `f118b685`**: push-run `49587134141` ✓ и PR-run `49587156477` ✓ (оба привязаны к HEAD). Примечание: bot-коммиты библиотеки (`694f07f5`) отдельно не запускают workflows (стандартное ограничение GITHUB_TOKEN) — содержимое покрыто составным запуском на HEAD |
| Тесты (локально, HEAD) | `npm test` **135: 118 pass, 0 fail, 17 skipped** (redis-integration); `test:redis` **17/17** (Redis 7.2.5); smoke API **10/10** |
| Lint / typecheck / build | ✓ / ✓ / ✓ |

## 1. Генерация сказок — DONE (с ограничениями демо)

- **API** `POST /api/generate-story` — `lullaby/app/api/generate-story/route.ts`. Порядок: guardBodySize (32 KB) → rate-limit → parseJsonBody → валидация → demo-фолбэк без ключа (200) → reserveBudget → OpenAI (chat.completions, `maxRetries: 0`, timeout 45 с) → settleBudget → ответ.
- **Промпт/модель** — `lullaby/lib/story.ts`: системная инструкция, JSON-схема ответа (title ≤160, text ≤5600), `computeStoryUsed`, `estimateStoryReserve`, `STORY_RAW_MAX=40000`.
- **Тесты**: `tests/story.test.ts`, `tests/route-story.test.ts` (полный маршрут с mock OpenAI: платный запрос доходит до провайдера; 429 до провайдера при бюджете; overrun; 502).
- **Проблемы**: реальные запросы OpenAI не проверялись (в среде нет доступа) — NEEDS VERIFICATION; demo-режим выдаёт универсальную историю (честно помечено в UI).
- **Зависимости**: budget, rate-limit, guard, ip, openai-client.

## 2. Озвучка (TTS) — DONE (с ограничениями)

- **API** `POST /api/generate-audio` — `lullaby/app/api/generate-audio/route.ts`; `lullaby/lib/tts.ts`: нарезка текста по предложениям (≤3800 символов/часть), `PartTimeoutError` → HTTP 504, ошибка провайдера → 502, `ttsTotalBudgetMs` (clamp 500…55 000 мс).
- **Голоса**: OpenAI `nova`/`shimmer`; скорость ru/uk 0.85, en 0.68; демо/библиотека — Web Speech API (ru 0.8/uk 0.8/en 0.65, pitch 1.1).
- **Кэш**: `lullaby/lib/audio-cache.ts` — Cache Storage `lullaby-audio-v1`, ключ SHA-256 (текст+голос+скорость+язык), хранит последние 10.
- **Тесты**: `tests/tts.test.ts`, `tests/route-audio.test.ts` (5 интеграционных), `tests/audio-cache.test.ts`.
- **Проблемы**: MP3 в конкретных браузерах — NEEDS VERIFICATION; обещания конкретного голоса не даются (честно).

## 3. Плеер — PARTIAL (полный локальный, без системных медиа-интеграций)

- **Реализовано** (`lullaby/components/App.tsx`, компонент `Player`): воспроизведение аудио и голосом браузера, пауза/резюм, seek, таймер сна 10/15/30, фоновая мелодия (WebAudio), громкость, текст сказки, фокус-ловушка/Escape, **мини-плеер при переходах** (свернуть без остановки звука), **продолжение с позиции** (`lullaby/lib/storage.ts`: `readProgress/saveProgress/clearProgress`, локально, до 30 записей).
- **Тесты**: `tests/progress.test.ts` (позиция/избранное/недавние); плеер в браузере — NEEDS VERIFICATION (ручная проверка).
- **Отсутствует (MISSING)**: управление с экрана блокировки (Media Session API), восстановление сессии после перезагрузки страницы (позиция — да, активная сессия — нет), скорость воспроизведения в UI.

## 4. Библиотека, серии, продолжения — PARTIAL

- **Библиотека** — PARTIAL: `lullaby/lib/library.ts` (**20 сказок**: 5 серий × 4 эпизода) + `lullaby/lib/library-more.json` (**60 новых** из плана 100 слотов; **всего сейчас 80 сказок**; генерация `lullaby/scripts/gen-library.mjs` (Gemini) через `gen-lullaby-library.yml`; RU/UK/EN в каждой записи), категории/фильтры из данных (`lullaby/lib/catalog.ts`: темы, миры, возраст, настроения, длительность; счётчики `categoryCounts`; популярные `popularPicks`).
- **Серии** — PARTIAL: существуют только предзаполненные серии библиотеки (эпизоды 1–4); **создание пользовательских серий, модель Series/SeriesEpisode — MISSING** (нет ни в данных, ни в API).
- **Продолжения** — PARTIAL: «Продолжить историю завтра» (`continueStory` в App.tsx) переносит хвост текста (≤750 символов) в поле `continuation` следующей генерации; **непротиворечивость персонажей между эпизодами не моделируется** (только имена героя/друга/мира в промпте).

## 5. Локальное хранение — DONE (только localStorage)

- `lullaby/lib/storage.ts`: истории (30), профиль, прогресс приключений, позиция прослушивания, избранное (100), недавние (20), согласие аналитики (`lullaby/lib/consent.ts`).
- **Облачного хранения, синхронизации, БД — НЕТ** (см. §9).

## 6. Аналитика — PARTIAL

- **Есть**: Яндекс.Метрика 114970007 (`lullaby/app/layout.tsx`, `lullaby/components/AnalyticsGate.tsx`) с **согласием** (`lullaby/lib/consent.ts`, `lullaby/lib/analytics.ts`: загрузка счётчика только после `accepted`, событие `consent`).
- **Нет (MISSING)**: продуктовых событий из MASTER TASK §9.1 (`story_created`, `audio_completed`, `subscription_*` …) — передаётся только базовый счётчик; панели администратора нет; тексты сказок/имена в Метрику не отправляются ✓.

## 7. Безопасность API — DONE (fail-closed), подробности в `security-gaps.md`

- **Body-guard** (`lullaby/lib/guard.ts`): потоковое чтение, лимит 32 КБ (story) / 64 КБ (audio), 413, честная оценка памяти.
- **Rate limit** (`lullaby/lib/rate-limit.ts`): Redis-Lua (окно 1 ч, story 8 / audio 12 на IP) + memory-фолбэк для dev/test; IP = первый доверенный hop XFF (`lullaby/lib/ip.ts`).
- **Бюджеты** (`lullaby/lib/budget.ts` v2.1): резерв/списание (Lua `RESERVE_LUA`/`SETTLE_LUA`, GETDEL — повторное списание невозможно), fail-closed при недоступности Redis (запрос отклоняется), overrun списывается фактом со статусом `overrun`, максимум одиночной заявки согласован с резервом story.
- **OpenAI** (`lullaby/lib/openai-client.ts`): `maxRetries: 0`, timeout 45 с, явный fetch (мок-тестируемо).
- **Тесты**: guard 15, budget 13, redis-lua 6 (настоящий Redis), rate-limit-redis 10, ip, openai-client, route-story/route-audio — всего покрытие API-слоя ≈ 60 сценариев (позитив+негатив).
- **Проверено тестами**: подмена параметров (валидация типов/лимитов), большие запросы (413), параллельные запросы (Lua-атомарность), повторное списание (GETDEL), отсутствие Redis (fail-closed), ошибки OpenAI (502), прерывание генерации (AbortController), недоступное аудио (ошибка плеера).
- **Не проверено**: отсутствие Redis именно в production-конфигурации Vercel (локально эмулировано), платёжных событий нет — проверка повторной обработки платежа неприменима (платежей нет).

## 8. Таймауты и обработка ошибок — DONE

- OpenAI text: timeout 45 с, `maxRetries: 0` (без скрытых повторных списаний); TTS: deadline 55 с (partTimeout мин(45 с, остаток−1 с)), 504 при обрыве части; HTTP-карта: 400 (валидация), 404, 413, 429 (лимит/бюджет), 502 (провайдер), 503 (нет ключа для аудио), 504 (таймаут TTS). Demo-фолбэк story — 200 с честной пометкой.
- Незавершённая генерация: клиентский AbortController при закрытии; **сохранение состояния незавершённой генерации между перезагрузками — MISSING**.

## 9. База данных, аккаунты, семья, облако, платежи — MISSING (весь блок)

Проверено grep-сканом зависимостей и исходников: **Prisma/Drizzle/PostgreSQL/MongoDB/Supabase/Firebase/next-auth/stripe — отсутствуют** в `lullaby/package.json` и исходниках.

| Сущность MASTER TASK §2.2 | Статус | Комментарий |
|---|---|---|
| Family, ParentAccount, ChildProfile | MISSING | Нет БД и авторизации; профиль ребёнка — локальный объект `Profile` (имя/возраст/компаньон/герой/друг) в localStorage; **имя не является идентификатором** (используется только в промпте) |
| Story (серверная) | MISSING | Истории только в localStorage (`storage.ts`); сервер не хранит сказки |
| AudioAsset | MISSING | Аудио — Cache Storage браузера; серверной объектной модели нет |
| Series / SeriesEpisode | PARTIAL | Только предзаполненные данные библиотеки |
| Favorite | PARTIAL | Локально (`favorites` в storage.ts) |
| Subscription / UsageLedger | MISSING | Premium — **только визуальная заготовка** (кнопка «Скоро», `App.tsx`), серверной проверки нет |
| ConsentRecord | PARTIAL | Локальное согласие аналитики (`lullaby.consent.v1`); серверного журнала нет |
| AuditLog | MISSING | Нет |

- **Авторизация/регистрация/email — MISSING**. Семейная изоляция неприменима (нет аккаунтов); правило «не доверять client family_id» будет реализовано на этапе 3.
- **Облачное хранилище аудио — MISSING** (требования MASTER TASK §4.2 не реализованы).
- **Миграции — неприменимы** (БД нет); при создании БД — начальная миграция + `schema.sql`/ORM-снимок.

## 10. Free/Premium и платежи — MISSING (только UI-заготовка)

- Premium-карточка в hero (`App.tsx`) — интерфейсная заготовка со статусом «Скоро», **серверного механизма нет — помечено как незавершённое** (не имитируем готовность).
- Тарифы, entitlement service, платёжный адаптер, webhook, idempotency — отсутствуют. Проверка повторной обработки платежного события отложена до этапа 8.

## 11. Дизайн/UX — DONE (2.0, мобильная верификация — NEEDS VERIFICATION)

- Палитра/типографика/иллюстрации миров/главная по макету — `lullaby/app/globals.css`, `REDESIGN-2.0.md` (статусы разделов).
- Экраны: Главная (hero + популярные + миры + конструктор), Библиотека (фильтры), «Мои сказки» (вкладки), Плеер, Мини-плеер. Экраны семейного кабинета/подписки/приватности — MISSING (зависят от этапов 3/7/8).
- **Мобильная проверка на 6 ширинах × 3 языка — не выполнена** (Фаза 7 плана, NEEDS VERIFICATION); `prefers-reduced-motion` поддержан.

## 12. Тесты — DONE по API-слою; пробелы ниже

### 12.1 Автоматические проверки (выполнены на HEAD `f118b685`, воспроизводимы командами)

| Проверка | Команда | Результат на HEAD |
|---|---|---|
| Unit + интеграционные | `npm test` | 135: 118 pass, 0 fail, 17 skipped (redis-integration) |
| Redis-интеграция (настоящий Redis 7.2.5) | `REDIS_URL=… npm run test:redis` | 17/17 |
| API smoke (10 сценариев) | `npm run smoke` (against `next start`) | 10/10 |
| Lint | `npm run lint` | 0 warnings |
| TypeScript | `npm run typecheck` | ✓ |
| Production build | `npx next build` | ✓ (8/8 static pages) |
| CI pipeline | GitHub Actions `lullaby-ci.yml` | ✓ на HEAD (runs 49587134141 / 49587156477) |

### 12.2 Проверки, требующие РУЧНОГО выполнения / внешней среды (автотестами НЕ покрыты)

| Проверка | Почему не автоматизирована | Где выполнить |
|---|---|---|
| MP3-воспроизведение в Chrome/Safari/Firefox | нужен реальный браузер | ручная проверка / Playwright (PR-01) |
| Клавиатура и screen reader (доступность плеера) | нужны assistive-инструменты | ручная проверка |
| Таймер сна и фоновое воспроизведение на устройстве | нужен реальный девайс/экран блокировки | ручная проверка |
| Мобильная матрица 360/390/430/768/1024/1440 × RU/UA/EN | нет браузерного рантайма в CI | Фаза 7 / PR-01 |
| Реальные запросы OpenAI (text/TTS) | среда без доступа к api.openai.com; деньги | прод-проверка владельцем |
| Production Redis/прокси Vercel (fail-closed на живом стенде) | нет production-окружения | стейдж-проверка |
| Нагрузочное поведение (параллельные семьи) | нет нагрузочного стенда | PR-01 (k6/autocannon) |
| Платёжные сценарии | платежей нет (MISSING) | этап 8 (sandbox) |

- **Есть**: 135 автотестов (unit + redis-integration на настоящем Redis 7.2.5 + smoke 10 API-проверок); CI `lullaby-ci.yml` (lint → tsc → unit → redis-service → build → smoke).
- **Критические пробелы тестирования (MISSING)**: e2e/браузерные (плеер, конструктор), нагрузочные, тесты изоляции аккаунтов (нет самих аккаунтов), платёжные sandbox-тесты, тесты БД, security-тесты авторизации (нет авторизации), регрессия мобильных вёрсток.

## 13. Сводная таблица функций MASTER TASK

| Функция (MASTER TASK) | Статус | Основные файлы |
|---|---|---|
| Генерация сказки (RU/UK/EN) | DONE | `app/api/generate-story/route.ts`, `lib/story.ts` |
| TTS-озвучка + кэш | DONE | `app/api/generate-audio/route.ts`, `lib/tts.ts`, `lib/audio-cache.ts` |
| Плеер (таймер, фон, позиция, мини-плеер) | PARTIAL | `components/App.tsx`, `lib/storage.ts` |
| Библиотека готовых сказок (~100) | PARTIAL (**80 фактически**: 20 серий + 60 новых из плана 100 новых) | `lib/library.ts`, `lib/library-more.json`, `scripts/gen-library.mjs` |
| Серии | PARTIAL (предзаполненные) | `lib/library.ts` |
| Продолжение истории | PARTIAL | `components/App.tsx` (`continueStory`) |
| Локальное хранение | DONE | `lib/storage.ts` |
| Аналитика (Метрика + согласие) | PARTIAL | `lib/consent.ts`, `lib/analytics.ts`, `components/AnalyticsGate.tsx` |
| Защита API (лимиты, бюджеты, guard) | DONE | `lib/guard.ts`, `lib/rate-limit.ts`, `lib/budget.ts`, `lib/ip.ts` |
| БД PostgreSQL + миграции | MISSING | — |
| Родительские аккаунты / авторизация | MISSING | — |
| Семейная модель и изоляция | MISSING | — |
| Облачное хранение/синхронизация | MISSING | — |
| Free/Premium (серверная проверка) | MISSING (UI «Скоро») | `components/App.tsx` (заготовка) |
| Платежи/подписки/webhook | MISSING | — |
| Продуктовые события аналитики + панель | MISSING | — |
| Редакторская библиотека (статусы публикации) | MISSING | — |
| Удаление аккаунта/данных, GDPR-механизмы | MISSING (только локальный clear) | `lib/storage.ts` |
| Мобильная верификация (Фаза 7) | NEEDS VERIFICATION | — |

## 14. Зависимости и риски

- Всё «семейное/платёжное» зависит от этапа 2–3 (БД + авторизация) — без них изоляция и entitlement невозможны.
- Аудио-облако зависит от выбора Object Storage (этап 2) и не должно ломать локальный кэш.
- Деплой Vercel ограничен lock-файлом `@img/*` (известная ошибка публикаций) — риск до пересборки lock-файла.
- Gemini-лимиты на генерацию библиотеки (батчи устойчивы к пропускам).
- Стоимость OpenAI контролируется бюджетами (env-настройки); реальные production-настройки не изменялись.
