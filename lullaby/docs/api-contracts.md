# api-contracts.md — Контракты API (Этап 2)

Статус: **ПРЕДЛОЖЕНИЕ НА СОГЛАСОВАНИЕ**. Базовый путь `/api/v1`. Существующие
`/api/generate-story`, `/api/generate-audio` сохраняются для совместимости (локальный
режим) и продублируются в v1 с серверными проверками прав.

## 1. Общие правила

- **Аутентификация**: HttpOnly-сессионная cookie (`lullaby_session`); для не-GET —
  заголовок `X-CSRF-Token` (double-submit).
- **Ошибки**: единый формат
  `{"error": {"code": "validation|auth|forbidden|not_found|conflict|limit|provider|internal", "message": "...", "details": {...}}}`
  + HTTP-статусы: 400 валидация, 401 нет сессии, 403 нет прав, 404 нет ресурса,
  409 конфликт, 413 тело, 429 лимит/бюджет, 502 провайдер, 504 таймаут.
- **Идемпотентность**: заголовок `Idempotency-Key` на мутации (создание сказки, оплата);
  повтор с тем же ключом → исходный результат.
- **Пагинация**: `?cursor=&limit=` (limit ≤100).
- **Все запросы к семейным данным**: `family_id` берётся из сессии; поле в теле —
  отвергается при расхождении (403).

## 2. Auth (PR-03)

| Метод | Путь | Описание |
|---|---|---|
| POST | /api/v1/auth/register | {email, password} → 201, письмо подтверждения |
| POST | /api/v1/auth/verify-email | {token} → 204 |
| POST | /api/v1/auth/login | {email, password} → 204 (cookie), rate limit |
| POST | /api/v1/auth/logout | отзыв текущей сессии → 204 |
| POST | /api/v1/auth/password/forgot | {email} → 204 (без раскрытия существования) |
| POST | /api/v1/auth/password/reset | {token, password} → 204, отзыв сессий |
| POST | /api/v1/auth/password/change | {old, new} → 204 |
| GET | /api/v1/auth/sessions | список активных сессий |
| DELETE | /api/v1/auth/sessions/:id | отзыв сессии |
| DELETE | /api/v1/auth/account | запрос удаления аккаунта (email-подтверждение) |

## 3. Семья и профили (PR-04)

| Метод | Путь | Описание |
|---|---|---|
| GET | /api/v1/family | семья текущего пользователя |
| POST | /api/v1/family/children | создать профиль ребёнка {display_name?, age_group, ...} |
| PATCH | /api/v1/family/children/:id | изменить (проверка принадлежности!) |
| DELETE | /api/v1/family/children/:id | удалить профиль (?delete_stories=true) |
| GET | /api/v1/family/export | экспорт данных (см. data-retention §3) |
| GET | /api/v1/entitlements | {plan, limits:{stories_day,...}, used, reset_at} — сервер источник истины |

## 4. Сказки и библиотека (PR-05/PR-06)

| Метод | Путь | Описание |
|---|---|---|
| GET | /api/v1/stories | список семьи (фильтры: child, topic, language; пагинация) |
| POST | /api/v1/stories | генерация: {child_profile_id, topic, language, hero?, world?, length, continuation_of?} → 202 {story_id, generation_status:'pending'} |
| GET | /api/v1/stories/:id | сказка (403 — чужая) |
| DELETE | /api/v1/stories/:id | soft-delete → hard через 30 дней |
| GET | /api/v1/library | общая библиотека (категории/фильтры из данных) |
| GET | /api/v1/series | серии (общие + семейные) |
| POST | /api/v1/series | создать серию {title, hero_id?, world_id?} |
| POST | /api/v1/series/:id/episodes | {story_id, episode_number} |
| GET/POST/DELETE | /api/v1/favorites(/:storyId) | избранное |
| GET/PUT | /api/v1/stories/:id/position | позиция прослушивания {position_sec, finished} |
| POST | /api/v1/sync/import | импорт локальных данных (идемпотентно по client_id) |

## 5. Аудио (PR-05)

| Метод | Путь | Описание |
|---|---|---|
| POST | /api/v1/stories/:id/audio | {voice, language, speed} → 202 (очередь) / 200 (из кэша) |
| GET | /api/v1/stories/:id/audio/:assetId | 200 {url, expires_at} — подписанный URL после authorize |

## 6. Платежи (PR-08)

| Метод | Путь | Описание |
|---|---|---|
| POST | /api/v1/billing/checkout | {plan} → {checkout_url} (создано сервером) |
| POST | /api/v1/billing/portal | → {portal_url} (управление подпиской) |
| GET | /api/v1/billing/subscription | статус подписки |
| POST | /api/v1/payments/webhook | провайдер: подпись обязательна; идемпотентность по provider_event_id; 200 только после сохранения события |

Webhook-контракт (универсальный вход адаптера):
`{provider_event_id, type, data:{customer_id, subscription_id, plan, status, period}}` —
адаптер нормализует формат провайдера; обработка: upsert Subscription → пересчёт
entitlement → AuditLog.

## 7. Согласия (PR-11)

| Метод | Путь | Описание |
|---|---|---|
| GET | /api/v1/consents | текущие согласия с версиями политик |
| POST | /api/v1/consents | {consent_type, policy_version, granted:true} |
| POST | /api/v1/consents/:type/revoke | отзыв |

## 8. Административное (PR-09, только админы)

| Метод | Путь | Описание |
|---|---|---|
| GET | /api/v1/admin/stats | активные семьи, генерации, ошибки, расходы (агрегаты) |
| GET | /api/v1/admin/audit | журнал аудита (фильтры) |

## 9. Лимиты и бюджеты (существующие правила + план)

- rate limit IP (существующий): story 8/ч, audio 12/ч; login 5/15мин;
- бюджеты дня по планам (entitlement): Free/Premium — расчёт себестоимости прилагается
  к PR-07 (MASTER §7.2 «не устанавливать лимиты произвольно»);
- размер тела: story 32 КБ, audio 64 КБ (существующий guard).

## 10. Обложки сказок: бесплатный генератор изображений

### `POST /api/generate-cover`

Тело (≤2 КБ): `{ "world": "<id из каталога>", "hero": "<id>", "friend": "<id>" }`.
Значения строго из каталога (`adventures`/`heroes`/`friends`), всё прочее игнорируется.

Ответ 200 — один из вариантов:

```json
{ "coverUrl": "/api/cover/<32 hex>" }                    // сгенерировано и сохранено
{ "coverUrl": "/api/cover/<32 hex>", "cached": true }    // взято из кэша, лимит не тратится
{ "coverUrl": null, "fallback": true, "reason": "disabled" | "quota" | "storage_unavailable" | "provider_error" | "timeout" | "bad_image" }
```

`fallback: true` — штатный ответ, а не ошибка: интерфейс оставляет готовую обложку
мира `public/worlds/<world>.jpg`. 400 — неизвестный мир/некорректное тело, 413 — тело
больше 2 КБ. Ограничения: 6 генераций/час на IP, 40/сутки на сервис.

В провайдер изображений уходят ТОЛЬКО значения каталога. Имя ребёнка, возраст,
свободная тема и текст сказки не отправляются, изображения детей не генерируются
(в промпте всегда «no people»).

### `GET /api/cover/:key`

Отдаёт картинку из кэша. `:key` — 32 hex-символа (sha256 промпта); иные значения → 404.
Заголовки: `Cache-Control: public, max-age=31536000, immutable`, `nosniff`,
`Content-Security-Policy: default-src 'none'; sandbox`. Обложка не содержит детских и
персональных данных и не публикуется в общей библиотеке — она показывается только в
карточке и плеере той семьи, которая создала сказку.
