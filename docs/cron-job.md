# Расписание фабрики: cron-job.org

В репозитории **нет** `schedule:` у `new_app.yml` — расписание живёт на [cron-job.org](https://cron-job.org),
оттуда приходит `workflow_dispatch`. Так фабрика не запускается, пока владелец не настроит задания.

## Токен GitHub

1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token.
2. Repository access: **Only select repositories** → `kostruband-blip/Skazki`.
3. Repository permissions → **Actions: Read and write** (остальное — No access).
4. Скопировать токен. **Хранить только в cron-job.org**, не в репозитории и не в чате.

## Задания (3)

| # | Что | Когда | Cron (Europe/Kyiv) |
|---|-----|-------|--------------------|
| 1 | Новая сказка (`new_app.yml`) | Вторник 10:47 | `47 10 * * 2` |
| 2 | Новая сказка (`new_app.yml`) | Пятница 10:47 | `47 10 * * 5` |
| 3 | **Переделка иллюстраций** (`refresh_images.yml`) | Ежедневно 07:17 | `17 7 * * *` |

### Как создать задание на cron-job.org (пошагово)

1. Откройте [cron-job.org](https://cron-job.org) и войдите в аккаунт.
2. Откройте раздел **Cronjobs** → нажмите **Create cronjob**.
3. **Title** — название из таблицы (например «Переделка иллюстраций»).
4. **URL** — впишите адрес задания (см. ниже).
5. В блоке **Schedule** выберите вкладку **Crontab** и впишите выражение из таблицы; таймзона задания — **Europe/Kyiv**.
6. В блоке **Request**: Method — **POST**; добавьте заголовки (Headers) и тело (Body) — см. ниже.
7. Нажмите **Save**. Проверка: в истории задания (**History**) должен появиться ответ **HTTP 204**.

Успешный ответ: **HTTP 204** (workflow создан). 404 — неверный токен/права; 422 — нет ветки `main`.

### Задания 1–2: новая сказка

- **URL:** `https://api.github.com/repos/kostruband-blip/Skazki/actions/workflows/new_app.yml/dispatches`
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

### Задание 3: переделка иллюстраций

- **URL:** `https://api.github.com/repos/kostruband-blip/Skazki/actions/workflows/refresh_images.yml/dispatches`
- **Method:** `POST`
- **Headers:** те же, что в заданиях 1–2.
- **Body:**
  ```json
  {"ref": "main", "inputs": {"scheduled": "true"}}
  ```
- Crontab: `17 7 * * *` (Europe/Kyiv) — каждый день в 07:17 по Киеву (05:17 UTC).
- При `scheduled=true` и пустых `slugs` конвейер сам выбирает **до 3 приложений** с недостающими картинками.
  Один запуск ≈ до 54 картинок ≈ 5 200 из 10 000 нейронов в сутки; при исчерпании квоты останавливается
  и продолжает после сброса (00:00 UTC).

## Что делает запуск

1. Предохранители: ≥170 проектов Vercel → стоп; >3 открытых PR фабрики → пропустить с уведомлением.
2. Берёт первое свободное незанятое приложение из `apps/topics.txt` (дубли по apps/* и открытым PR пропускает).
3. Генерирует приложение через Gemini (тексты ru/uk/en + 12–18 SVG).
4. Ставит зависимости, прогоняет QA-гейт, снимает скриншоты Playwright.
5. Создаёт ветку `factory/<slug>-<дата>` и PR владельцу. **Деплоя нет.**
6. Шлёт Telegram-уведомление, если заданы `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`.

После слияния PR публикация — отдельным ручным запуском `Publish approved app` (раздел 6 промта).
