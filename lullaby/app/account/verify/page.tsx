'use client';
// /account/verify — подтверждение email по ссылке из письма (PR-03).
import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Moon, MailCheck, MailWarning } from 'lucide-react';
import { useUiLang } from '../useUiLang';

function VerifyInner() {
  const params = useSearchParams();
  const { t } = useUiLang();
  const [status, setStatus] = useState<'working' | 'ok' | 'fail'>('working');

  useEffect(() => {
    const token = params.get('token');
    if (!token) {
      setStatus('fail');
      return;
    }
    fetch('/api/v1/auth/verify-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }).then((r) => setStatus(r.ok ? 'ok' : 'fail')).catch(() => setStatus('fail'));
  }, [params]);

  return (
    <>
    <div className="account-head">
      <h1><Moon size={22} style={{ color: 'var(--gold)', verticalAlign: '-3px' }} /> {t('Подтверждение')} <em>email</em></h1>
    </div>
    <div className="account-card" style={{ textAlign: 'center' }}>
      {status === 'working' && <p className="sub">{t('Проверяем ссылку…')}</p>}
      {status === 'ok' && (
        <>
          <MailCheck size={30} style={{ color: 'var(--ok)' }} />
          <h2>{t('Email подтверждён')}</h2>
          <p className="sub">{t('Теперь доступны все функции семейного аккаунта.')}</p>
          <Link className="main-button" href="/account">{t('Перейти в кабинет')}</Link>
        </>
      )}
      {status === 'fail' && (
        <>
          <MailWarning size={30} style={{ color: '#e8a2a2' }} />
          <h2>{t('Ссылка недействительна')}</h2>
          <p className="sub">{t('Возможно, она уже использована или истёк срок. Запросите новое письмо в кабинете.')}</p>
          <Link className="main-button" href="/account">{t('В кабинет')}</Link>
        </>
      )}
    </div>
    </>
  );
}

export default function VerifyPage() {
  return (
    <div className="site-shell">
      <div className="stars-bg" />
      <main className="account-wrap">
        <Suspense fallback={<p className="sub">…</p>}>
          <VerifyInner />
        </Suspense>
      </main>
    </div>
  );
}
