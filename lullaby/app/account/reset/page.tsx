'use client';
// /account/reset — установка нового пароля по ссылке из письма (PR-03).
import { useState, Suspense, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Moon, KeyRound, CheckCircle2, XCircle } from 'lucide-react';
import { useUiLang } from '../useUiLang';

function ResetInner() {
  const params = useSearchParams();
  const { t } = useUiLang();
  const [status, setStatus] = useState<'form' | 'ok' | 'fail'>('form');
  const [error, setError] = useState('');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const token = params.get('token') ?? '';
    const password = String(new FormData(e.target as HTMLFormElement).get('password') ?? '');
    const r = await fetch('/api/v1/auth/password/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, password }),
    });
    if (r.ok) setStatus('ok');
    else {
      const b = await r.json().catch(() => ({}));
      setError(b?.error?.message || t('Не удалось сменить пароль.'));
      setStatus('fail');
    }
  }

  return (
    <>
    <div className="account-head">
      <h1><Moon size={22} style={{ color: 'var(--gold)', verticalAlign: '-3px' }} /> {t('Восстановление')} <em>{t('доступа')}</em></h1>
    </div>
    <div className="account-card">
      {status === 'ok' ? (
        <div style={{ textAlign: 'center' }}>
          <CheckCircle2 size={30} style={{ color: 'var(--ok)' }} />
          <h2>{t('Пароль изменён')}</h2>
          <p className="sub">{t('Все прежние сессии завершены. Войдите с новым паролем.')}</p>
          <Link className="main-button" href="/account">{t('Войти')}</Link>
        </div>
      ) : (
        <>
          <h2><KeyRound size={17} /> {t('Новый пароль')}</h2>
          <p className="sub">{t('Минимум 8 символов. Ссылка действует один час.')}</p>
          <form className="account-form" onSubmit={onSubmit}>
            <label className="field-label" htmlFor="reset-pw">{t('Новый пароль')}</label>
            <input id="reset-pw" name="password" type="password" required minLength={8} autoComplete="new-password" />
            <button className="main-button" type="submit">{t('Сменить пароль')}</button>
          </form>
          {error && <p className="error" role="alert"><XCircle size={12} /> {error}</p>}
        </>
      )}
    </div>
    </>
  );
}

export default function ResetPage() {
  return (
    <div className="site-shell">
      <div className="stars-bg" />
      <main className="account-wrap">
        <Suspense fallback={<p className="sub">…</p>}>
          <ResetInner />
        </Suspense>
      </main>
    </div>
  );
}
