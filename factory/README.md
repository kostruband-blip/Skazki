# Фабрика детских приложений

Генератор приложений TaleNook: движки из `appkit/engines`, контент и SVG — от Gemini
(кроме шага 2 — SafeKids собран вручную). Запускается GitHub Actions `new_app.yml`
(вручную или с cron-job.org, см. `docs/cron-job.md`), результат — ветка + PR, без деплоя.

## Команды

```bash
# выбрать свободную тему из apps/topics.txt (дубли по apps/* и открытым PR пропускаются)
node factory/generate.mjs --pick --ignore-slugs "stepread,soundplay"

# сгенерать приложение по конкретной теме
node factory/generate.mjs --topic "reader | Читаем по слогам | 4-6" --slug myapp [--skip-qa]

# QA-гейт (4 группы: заглушки, языки, иллюстрации, HTML/Метрика)
node factory/qa.mjs --app apps/myapp          # со сборкой
node factory/qa.mjs --app apps/myapp --skip-build

# тесты генератора (с моком Gemini, без реальных запросов)
node --test factory/tests/*.test.mjs

# скриншоты собранного приложения (нужен playwright)
node factory/screenshots.mjs --app apps/myapp
```

## Ключи Gemini

`GEMINI_API_KEY` (обязателен) + `GEMINI_KEY_2`, `GEMINI_KEY_3` — секреты репозитория.
Клиент `factory/gemini.mjs`: список моделей кэшируется на 6 ч, кольцо «модель × ключ»,
минимум 7 с между запросами, паузы по спецификации (429 limit:0 → 24 ч, per-day → до
тихоокеанской полуночи, поминутный → retryDelay, 401/403 → 24 ч, 404 → 6 ч, 400 → 10 мин,
5xx → 2 мин).

## Публикация (после merge PR)

Вручную: Actions → **Publish approved app** → слаг, `quota_confirmed=true`.
Фазы: `factory/vercel_publish.py prepare` (счётчик Метрики + site.json) → коммит в main →
`deploy` (проект Vercel, деплой по SHA, алиас, проверки 200 / нет x-vercel-error /
tag.js + k.src=r, без редиректов). При любой ошибке — стоп без повторов.
