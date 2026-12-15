# deployment.md — Развёртывание и эксплуатация (Этап 2)

Статус: **ПРЕДЛОЖЕНИЕ НА СОГЛАСОВАНИЕ**. Текущий деплой: Vercel (`lullaby/vercel.json`,
авто-деплой git-событиями выключен, публикации вручную). Известная проблема: публикации
падают из-за неполных lock-файлов `@img/*` в `package-lock.json` (не трогать корень репо;
чинить пересборкой lock-файла в рамках lullaby/ с проверкой `npx -y npm@11 ci --dry-run`).

## 1. Окружения

| Окружение | Назначение | БД | Redis | Storage | Ключи OpenAI |
|---|---|---|---|---|---|
| dev | локальная разработка | local postgres (docker) | local redis | local/S3-минио | test-ключ (ограничен) |
| staging | проверка перед prod | отдельная БД | отдельный | отдельный bucket | test |
| prod | клиенты | production | production | production | production (ротация) |

Разделение обязательно: никаких production-ключей в dev; staging — отдельный проект Vercel.

## 2. Переменные окружения (без значений)

Существующие: `OPENAI_API_KEY`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `RATE_LIMIT_SALT`,
`RATE_LIMIT_MODE`, `BUDGET_*_PER_DAY`, `TTS_TOTAL_BUDGET_MS`, `TRUSTED_PROXY_HOPS`.
Новые (по этапам):
`DATABASE_URL` (PostgreSQL, pooled), `DIRECT_DATABASE_URL` (миграции), `SESSION_SECRET`,
`AUTH_SECRET`, `EMAIL_API_KEY`, `EMAIL_FROM`, `STORAGE_ENDPOINT`, `STORAGE_BUCKET`,
`STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_SIGNING_KEY`, `PAYMENT_PROVIDER`,
`PAYMENT_SECRET_KEY`, `PAYMENT_WEBHOOK_SECRET`, `ADMIN_USER_IDS`.

Правила: секреты — только в env-хранилище платформы; никогда в `NEXT_PUBLIC_*`; проверка
сборки на отсутствие секретов в бандле; ротация: OPENAI/EMAIL/PAYMENT — при компрометации
и не реже 1 раза в год (журнал ротации в AuditLog).

## 3. CI/CD (расширение существующего `lullaby-ci.yml`)

Текущий pipeline: lint → typecheck → unit → redis-service → build → smoke.
Добавляется по этапам:
- PR-02: job миграций на тестовой БД (docker service postgres) + интеграционные тесты БД;
- PR-03+: security-тесты (авторизация/изоляция) обязательный gate;
- PR-08: тесты webhook (подпись/идемпотентность) обязательный gate;
- деплой staging — автоматический на main; **production — вручную по решению владельца**.

## 4. Миграции БД

- нумерованные SQL (`server/db/migrations/`, см. `database-schema.md` §4);
- применяются job'ом перед релизом (`npm run db:migrate`), откат — down-скрипты;
- правило: миграция обратно совместима (expand→migrate→contract), чтобы старый билд
  работал во время выката.

## 5. Наблюдаемость

- ошибки: централизованный лог (Vercel Logs) + алерты на 5xx-скорость;
- метрики: время генерации, доля failed, очередь, расходы OpenAI (UsageLedger-агрегаты);
- uptime-пинг `/api/v1/health` (без данных) с внешнего монитора.

## 6. Бэкапы и восстановление

- PostgreSQL: PITR (по провайдеру) + ежедневный snapshot, ретеншен 30 дней
  (месячные — 1 год); Object Storage: versioning/lifecycle (см. `data-retention.md`);
- тест восстановления: ежеквартально на staging (мастер §13);
- план отката: откат билда Vercel + миграции down; данные пишутся в обратно совместимой
  схеме — откат приложения без отката данных.

## 7. Нагрузка и лимиты платформы

- Vercel: таймаут функции (ограничение long-running) — генерация выносится в очередь
  (worker-функция/отдельный процесс на контейнере при PR-12);
- Redis: лимиты операций — бюджетные резервы уже экономят вызовы;
- ожидаемая начальная нагрузка: пилот (десятки семей) — монолит достаточен.

## 8. Известные ограничения

- lock-файлы `@img/*` (публикации) — обход: ручная публикация, чинится в рамках lullaby;
- bot-коммиты (генерация библиотеки) не запускают CI (ограничение GITHUB_TOKEN) —
  добавить валидатор библиотеки вручную/по расписанию;
- workflow_dispatch работает только после регистрации workflow на main.
