'use client';
// /account/restore — отмена удаления аккаунта по ссылке из письма (ЭТАП 11).
import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Moon, ShieldCheck, ShieldAlert } from 'lucide-react';
import { useUiLang } from '../useUiLang';

function RestoreInner() {
  const params = useSearchParams();
  const { t } = useUiLang();
  const [status, setStatus] = useState<'working' | 'ok' | 'fail'>('working');

  useEffect(() => {
    const token = params.get('token');
    if (!token) {
      setStatus('fail');
      return;
    }
    fetch('/api/v1/auth/account/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }).then((r) => setStatus(r.ok ? 'ok' : 'fail')).catch(() => setStatus('fail'));
  }, [params]);

  return (
    <>
      <div className="account-head">
        <h1>
          <Moon size={22} style={{ color: 'var(--gold)', verticalAlign: '-3px' }} /> {t('Восстановление')} <em>{t('аккаунта')}</em>
        </h1>
      </div>
      <div className="account-card" style={{ textAlign: 'center' }}>
        {status === 'working' && <p className="sub">{t('Проверяем ссылку…')}</p>}
        {status === 'ok' && (
          <>
            <ShieldCheck size={30} style={{ color: 'var(--ok)' }} />
            <h2>{t('Удаление отменено')}</h2>
            <p className="sub">{t('Аккаунт и данные семьи сохранены. Войдите, чтобы продолжить.')}</p>
            <Link className="main-button" href="/account">{t('Перейти в кабинет')}</Link>
          </>
        )}
        {status === 'fail' && (
          <>
            <ShieldAlert size={30} style={{ color: '#e8a2a2' }} />
            <h2>{t('Ссылка недействительна')}</h2>
            <p className="sub">{t('Возможно, она уже использована или истёк срок.')}</p>
            <Link className="main-button" href="/account">{t('В кабинет')}</Link>
          </>
        )}
      </div>
    </>
  );
}

export default function RestorePage() {
  return (
    <Suspense fallback={<p className="sub">…</p>}>
      <RestoreInner />
    </Suspense>
  );
}
