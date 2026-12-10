# Расписание фабрики: cron-job.org

В репозитории **нет** `schedule:` у `new_app.yml` — расписание живёт на [cron-job.org](https://cron-job.org),
оттуда приходит `workflow_dispatch`. Так фабрика не запускается, пока владелец не настроит задания.

## Токен GitHub

1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token.
2. Repository access: **Only select repositories** → `kostruband-blip/Skazki`.
3. Repository permissions → **Actions: Read and write** (остальное — No access).
4. Скопировать токен. **Хранить только в cron-job.org**, не в репозитории и не в чате.

## Задания (2 штуки)

| # | Когда | Cron (Europe/Kyiv) |
|---|-------|--------------------|
| 1 | Вторник 10:47 | `47 10 * * 2` |
| 2 | Пятница 10:47 | `47 10 * * 5` |

Настроить каждое задание на cron-job.org:

- **URL:** `https://api.github.com/repos/kostruband-blip/Skazki/actions/workflows/new_app.yml/dispatches`
- **Method:** `POST`
- **Headers:**
  ```
  Authorization: Bearer <ТОКЕН_GITHUB>
  Accept: application/vnd.github+json
  X-GitHub-Api-Version: 2022-11-28
  Content-Type: application/json
  ```
- **Body:**
  ```json
  {"ref": "main", "inputs": {"scheduled": "true"}}
  ```
- Рекомендуемая таймзона задания: `Europe/Kyiv`.

Успешный ответ: **HTTP 204** (workflow создан). 404 — неверный токен/права; 422 — нет ветки `main`.

## Что делает запуск

1. Предохранители: ≥170 проектов Vercel → стоп; >3 открытых PR фабрики → пропустить с уведомлением.
2. Берёт первое свободное незанятое приложение из `apps/topics.txt` (дубли по apps/* и открытым PR пропускает).
3. Генерирует приложение через Gemini (тексты ru/uk/en + 12–18 SVG).
4. Ставит зависимости, прогоняет QA-гейт, снимает скриншоты Playwright.
5. Создаёт ветку `factory/<slug>-<дата>` и PR владельцу. **Деплоя нет.**
6. Шлёт Telegram-уведомление, если заданы `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`.

После слияния PR публикация — отдельным ручным запуском `Publish approved app` (раздел 6 промта).
