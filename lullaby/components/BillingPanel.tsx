'use client';
// Панель подписки в кабинете (ЭТАП 8, MASTER §8). Все права — на сервере:
// страница только отображает статус и инициирует оплату через серверные роуты.
// Sandbox-режим: реальные деньги не списываются; реальный провайдер — после
// решения владельца (docs/payments.md).
import { useCallback, useEffect, useState } from 'react';
import { Crown, CreditCard, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';

type Api = (path: string, method: string, body?: unknown) => Promise<Response>;

type SubState = {
  plan: string;
  premium: boolean;
  subscription: {
    provider: string;
    status: string;
    plan: string;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
  } | null;
};

export default function BillingPanel({
  api,
  t,
  lang,
}: {
  api: Api;
  t: (s: string) => string;
  lang: string;
}) {
  const [state, setState] = useState<SubState | null>(null);
  const [sandbox, setSandbox] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reload = useCallback(async () => {
    const r = await api('/api/v1/billing/subscription', 'GET');
    if (r.ok) setState((await r.json()) as SubState);
    else setError(t('Не удалось загрузить подписку.'));
  }, [api, t]);

  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('checkout') === 'sandbox') {
      setSandbox(true);
    }
    void reload();
  }, [reload]);

  async function startCheckout(plan: string) {
    setError(''); setNotice(''); setBusy('checkout');
    const r = await api('/api/v1/billing/checkout', 'POST', { plan });
    setBusy('');
    if (!r.ok) {
      setError(t('Не удалось начать оплату. Попробуйте позже.'));
      return;
    }
    const b = await r.json();
    if (b.sandbox) {
      setSandbox(true);
      setNotice(t('Sandbox-режим: реальные деньги не списываются.'));
      return;
    }
    if (typeof b.checkout_url === 'string') window.location.assign(b.checkout_url);
  }

  async function sandboxOutcome(outcome: string) {
    setError(''); setNotice(''); setBusy(outcome);
    const r = await api('/api/v1/billing/sandbox/complete', 'POST', {
      outcome,
      plan: state?.plan === 'premium_yearly' ? 'premium_yearly' : 'premium_monthly',
    });
    setBusy('');
    if (!r.ok) {
      setError(t('Не удалось выполнить операцию. Попробуйте позже.'));
      return;
    }
    await reload();
    setNotice(t('Готово.'));
  }

  const dateFmt = (iso: string | null) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'uk' ? 'uk-UA' : 'en-US', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  return (
    <section className="account-card" aria-label={t('Подписка')}>
      <h2>
        <Crown size={17} /> {t('Подписка')}
      </h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {!state && <p className="sub">{t('Загрузка…')}</p>}
      {state && (
        <>
          <div className="account-row">
            <div>
              <strong>{state.premium ? t('Premium') : t('Бесплатный тариф')}</strong>
              <div className="meta">
                {state.subscription
                  ? `${t('Действует до')}: ${dateFmt(state.subscription.current_period_end)}${
                      state.subscription.cancel_at_period_end ? ` · ${t('отмена в конце периода')}` : ''
                    }`
                  : t('Без подписки. Базовые функции доступны бесплатно.')}
              </div>
            </div>
            <span className={state.premium ? 'badge ok' : 'badge warn'}>{state.premium ? 'Premium' : 'Free'}</span>
          </div>
          {!state.premium && (
            <div className="account-actions">
              <button className="mini-button" disabled={!!busy} onClick={() => void startCheckout('premium_monthly')}>
                {busy === 'checkout' ? <LoaderCircle className="spin" size={13} /> : <CreditCard size={13} />} {t('Premium на месяц')}
              </button>
              <button className="mini-button" disabled={!!busy} onClick={() => void startCheckout('premium_yearly')}>
                {busy === 'checkout' ? <LoaderCircle className="spin" size={13} /> : <CreditCard size={13} />} {t('Premium на год')}
              </button>
            </div>
          )}
          {sandbox && (
            <div className="account-actions" role="group" aria-label={t('Оплата (sandbox)')}>
              <span className="meta">
                <ShieldCheck size={13} /> {t('Оплата (sandbox)')}:
              </span>
              {!state.premium && (
                <button className="mini-button" disabled={!!busy} onClick={() => void sandboxOutcome('success')}>
                  {t('Успешная оплата')}
                </button>
              )}
              {!state.premium && (
                <button className="mini-button" disabled={!!busy} onClick={() => void sandboxOutcome('failure')}>
                  {t('Оплата не удалась')}
                </button>
              )}
              {state.premium && !state.subscription?.cancel_at_period_end && (
                <button className="mini-button" disabled={!!busy} onClick={() => void sandboxOutcome('cancel')}>
                  {t('Отменить подписку (в конце периода)')}
                </button>
              )}
              {state.premium && (
                <button className="mini-button" disabled={!!busy} onClick={() => void sandboxOutcome('refund')}>
                  {t('Возврат платежа')}
                </button>
              )}
            </div>
          )}
          <div className="account-row">
            <div className="meta">{t('Цены и лимиты — предложение, финал утверждает владелец.')}</div>
            <button className="mini-button" onClick={() => void reload()} aria-label={t('Обновить')}>
              <RefreshCw size={13} /> {t('Обновить')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
