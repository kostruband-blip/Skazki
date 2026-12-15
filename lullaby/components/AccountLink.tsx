'use client';
// Ссылка «Аккаунт/Войти» в шапке главной (ЭТАП 10, UX 2.0).
// Статус сессии — по /api/v1/auth/me (косметика; доступ решает сервер).
// Разделение понятий: «Мой кабинет» в демо — локальная история, «Аккаунт» — /account.
import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';

export default function AccountLink({ t }: { t: (s: string) => string }) {
  const [signedIn, setSignedIn] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch('/api/v1/auth/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!alive) return;
        setSignedIn(!!b?.parent?.email);
        setChecked(true);
      })
      .catch(() => {
        if (alive) setChecked(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <button
      onClick={() => window.location.assign('/account')}
      aria-label={signedIn ? t('Аккаунт') : t('Войти')}
    >
      <UserRound size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
      {checked ? (signedIn ? t('Аккаунт') : t('Войти')) : t('Аккаунт')}
    </button>
  );
}
