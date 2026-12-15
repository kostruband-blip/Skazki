# Платежи и подписки (ЭТАП 8) — sandbox

Статус: **sandbox работает; реальный платёжный провайдер НЕ подключён** (решение
владельца). Production-платежи — только после полного прогона sandbox-сценариев и
явного решения владельца (MASTER §8; запрет на реальные платёжные настройки без
разрешения).

## Архитектура

```
браузер → POST /api/v1/billing/checkout {plan}     (сессия родителя)
        → {checkout_url, sandbox}                  (URL создаёт СЕРВЕР адаптером)
браузер → страница провайдера (sandbox: /account?checkout=sandbox)
провайдер → POST /api/v1/payments/webhook          (подпись обязательна)
          → normalize → webhook_events (идемпотентность)
          → upsert subscriptions → audit_logs
```

- `server/billing/payment-adapter.ts` — интерфейс `PaymentAdapter`
  (`verifySignature`, `normalize`, `createCheckout`, `createPortal`) + **SandboxPaymentAdapter**.
  Логика приложения НЕ привязана к конкретному провайдеру.
- `server/billing/payment-service.ts` — применение событий: upsert подписки
  (по provider+provider_subscription_id — повтор безопасен), запись audit_logs.
- Entitlement пересчитывается при чтении (`entitlements.ts`) — отдельного кэша нет.

## Webhook-контракт (универсальный вход адаптера)

```json
{ "provider_event_id": "…", "type": "subscription.activated",
  "data": { "customer_id": "…", "subscription_id": "…", "plan": "premium_monthly",
            "status": "active", "period": {"start": "…", "end": "…"},
            "cancel_at_period_end": false } }
```

Типы: `subscription.activated | subscription.updated | subscription.cancel_scheduled |
subscription.canceled | subscription.expired | invoice.payment_failed | payment.refunded`.

Гарантии:
- **Подпись обязательна** (fail closed): без настроенного `PAYMENTS_WEBHOOK_SECRET`
  любая подпись отклоняется. Схема sandbox: `t=<unix>,v1=<hmac-sha256("<t>.<body>")>`,
  окно 5 минут, timing-safe сравнение.
- **Идемпотентность** по `provider_event_id` (UNIQUE в webhook_events): повторная
  доставка → 200 `{duplicate: true}` без повторного применения.
- **200 только после сохранения** события; ошибка применения → событие `failed`, 400.
- Отмена (`cancel_scheduled`) сохраняет план и Premium до конца периода;
  `payment.refunded` снимает Premium немедленно; период в прошлом Premium не даёт.

## Сценарии §8.4 (закрыты интеграционными тестами `tests/integration/payments.test.ts`)

успех · отказ (past_due → free) · повтор (идемпотентность) · задержка (старый период
не продлевает) · отмена (до конца периода) · возврат (немедленно) · истечение
(resolvePlan выключает) · изоляция семей · неизвестный customer → 400 и `failed`.

## Переменные окружения

| Переменная | Назначение |
|---|---|
| `PAYMENTS_PROVIDER` | сейчас только `sandbox` (любое другое значение = ошибка конфигурации) |
| `PAYMENTS_WEBHOOK_SECRET` | секрет подписи webhook (≥16 символов), ТОЛЬКО сервер |

Секреты провайдера не попадают в браузер: checkout/portal URL создаются на сервере.

## Что требуется от владельца (РЕШЕНИЯ)

1. **Платёжный провайдер** по стране регистрации (LiqPay/Stripe/…): выбор влияет на
   юрисдикцию, налоги и форму оплаты. Реализация — новая ветка `PaymentAdapter`,
   остальной код не меняется.
2. **Цены подписок** — расчёт себестоимости в `cost-model.md`; финальные цены и
   лимиты утверждает владелец.
3. **Разрешение на production-платежи** — только после sandbox-пилота.
4. Юридические документы (оферта, возвраты) — силами владельца/юриста.

## Sandbox-симулятор

`POST /api/v1/billing/sandbox/complete {outcome: success|failure|cancel|refund, plan?}`
(только при `PAYMENTS_PROVIDER=sandbox`, только с сессией родителя) — воспроизводит
полный цикл провайдера на сервере: событие подписывается секретом → проверка подписи →
нормализация → сохранение → применение. В кабинете панель «Подписка» показывает
кнопки sandbox-исходов.
