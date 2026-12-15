'use client';
// /account — личный кабинет родителя (ЭТАП 3, MASTER §3.1–3.2).
// Все проверки прав — на сервере; эта страница не хранит секретов и не решает доступ.
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Moon, Users, ShieldCheck, KeyRound, LogOut, Trash2, UserPlus, MonitorSmartphone } from 'lucide-react';
import { translate, type Language } from '@/lib/i18n';
import AccountLibrary from '@/components/AccountLibrary';
import BillingPanel from '@/components/BillingPanel';
import PrivacyCard from '@/components/PrivacyCard';

type Child = {
  id: string;
  display_name: string | null;
  age_group: string;
  preferred_language: string;
  preferred_voice: string | null;
  preferred_hero: string | null;
  preferred_world: string | null;
};
type Session = { id: string; user_agent: string | null; created_at: string; current: boolean };

function csrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)lullaby_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

async function api(path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(path, {
    method,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export default function AccountPage() {
  const [lang, setLang] = useState<Language>('ru');
  const t = (s: string) => translate(lang, s);
  const [state, setState] = useState<'loading' | 'anon' | 'user'>('loading');
  const [email, setEmail] = useState('');
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [children, setChildren] = useState<Child[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [showAddChild, setShowAddChild] = useState(false);
  const [editingChild, setEditingChild] = useState<Child | null>(null);

  useEffect(() => {
    const saved = (localStorage.getItem('lullaby-ui-lang') as Language | null) || 'ru';
    setLang(saved);
    api('/api/v1/family', 'GET').then(async (r) => {
      if (r.ok) {
        const s = await api('/api/v1/auth/sessions', 'GET');
        const sb = s.ok ? await s.json() : { sessions: [] };
        setState('user');
        setSessions(sb.sessions ?? []);
        void reloadFamily();
        const me = await api('/api/v1/auth/me', 'GET');
        if (me.ok) {
          const mb = await me.json();
          setEmail(mb.parent?.email ?? '');
          setVerified(!!mb.parent?.email_verified);
        }
      } else {
        setState('anon');
      }
    });
  }, []);

  async function reloadFamily() {
    const r = await api('/api/v1/family', 'GET');
    if (r.ok) {
      const b = await r.json();
      setChildren(b.children ?? []);
    }
  }

  function switchLang(l: Language) {
    setLang(l);
    localStorage.setItem('lullaby-ui-lang', l);
  }

  async function onAuth(e: FormEvent) {
    e.preventDefault();
    setError(''); setNotice('');
    const form = new FormData(e.target as HTMLFormElement);
    const emailVal = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    if (mode === 'forgot') {
      const r = await api('/api/v1/auth/password/forgot', 'POST', { email: emailVal });
      setNotice(r.ok ? t('Если этот email зарегистрирован, письмо для сброса отправлено.') : t('Не удалось отправить письмо. Попробуйте позже.'));
      return;
    }
    const path = mode === 'register' ? '/api/v1/auth/register' : '/api/v1/auth/login';
    const r = await api(path, 'POST', { email: emailVal, password });
    if (!r.ok) {
      const b = await r.json().catch(() => ({}));
      setError(b?.error?.message || t('Не удалось выполнить вход.'));
      return;
    }
    if (mode === 'register') setNotice(t('Письмо для подтверждения отправлено на ваш email.'));
    setState('user');
    setEmail(emailVal);
    await reloadFamily();
    const s = await api('/api/v1/auth/sessions', 'GET');
    if (s.ok) setSessions((await s.json()).sessions ?? []);
  }

  async function logout() {
    await api('/api/v1/auth/logout', 'POST');
    setState('anon');
    setChildren([]); setSessions([]);
  }

  async function onChildSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const form = new FormData(e.target as HTMLFormElement);
    const payload = {
      display_name: String(form.get('display_name') ?? '').trim() || null,
      age_group: String(form.get('age_group') ?? '4-5'),
      preferred_language: String(form.get('preferred_language') ?? 'ru'),
    };
    const r = editingChild
      ? await api(`/api/v1/family/children/${editingChild.id}`, 'PATCH', payload)
      : await api('/api/v1/family/children', 'POST', payload);
    if (!r.ok) {
      const b = await r.json().catch(() => ({}));
      setError(b?.error?.message || t('Не удалось сохранить профиль.'));
      return;
    }
    setShowAddChild(false);
    setEditingChild(null);
    await reloadFamily();
  }

  async function removeChild(id: string) {
    if (!confirm(t('Удалить профиль ребёнка? Это действие нельзя отменить.'))) return;
    await api(`/api/v1/family/children/${id}`, 'DELETE');
    await reloadFamily();
  }

  async function onChangePassword(e: FormEvent) {
    e.preventDefault();
    setError(''); setNotice('');
    const form = new FormData(e.target as HTMLFormElement);
    const r = await api('/api/v1/auth/password/change', 'POST', {
      old: String(form.get('old') ?? ''),
      new: String(form.get('new') ?? ''),
    });
    if (!r.ok) {
      const b = await r.json().catch(() => ({}));
      setError(b?.error?.message || t('Не удалось сменить пароль.'));
      return;
    }
    (e.target as HTMLFormElement).reset();
    setNotice(t('Пароль изменён. Другие сессии завершены.'));
  }

  async function revokeSession(id: string) {
    await api(`/api/v1/auth/sessions/${id}`, 'DELETE');
    const s = await api('/api/v1/auth/sessions', 'GET');
    if (s.ok) setSessions((await s.json()).sessions ?? []);
  }

  async function deleteAccount() {
    if (!confirm(t('Удалить аккаунт? Данные будут удалены без возможности восстановления.'))) return;
    await api('/api/v1/auth/account', 'DELETE');
    setState('anon');
    setChildren([]); setSessions([]);
    setNotice(t('Аккаунт помечен для удаления. Сессии завершены.'));
  }

  return (
    <div className="site-shell">
      <div className="stars-bg" />
      <main className="account-wrap">
        <div className="account-head">
          <h1><Moon size={22} style={{ color: 'var(--gold)', verticalAlign: '-3px' }} /> {t('Личный')} <em>{t('кабинет')}</em></h1>
          <div className="account-actions">
            {(['ru', 'uk', 'en'] as Language[]).map((l) => (
              <button key={l} className={l === lang ? 'mini-button' : 'mini-button'} style={l === lang ? { borderColor: 'var(--gold)', color: 'var(--gold)' } : undefined} onClick={() => switchLang(l)}>{l.toUpperCase()}</button>
            ))}
            <Link href="/" className="mini-button">{t('На главную')}</Link>
          </div>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}

        {state === 'loading' && <p className="sub">{t('Загрузка…')}</p>}

        {state === 'anon' && (
          <section className="account-card">
            <h2><KeyRound size={17} /> {mode === 'register' ? t('Регистрация родителя') : mode === 'forgot' ? t('Восстановление доступа') : t('Вход для родителей')}</h2>
            <p className="sub">{t('Аккаунты создаются только для родителей. Детские профили принадлежат семейному аккаунту.')}</p>
            <form className="account-form" onSubmit={onAuth}>
              <label className="field-label" htmlFor="acc-email">{t('Email')}</label>
              <input id="acc-email" name="email" type="email" required autoComplete="email" placeholder="parent@example.com" />
              {mode !== 'forgot' && (
                <>
                  <label className="field-label" htmlFor="acc-password">{t('Пароль')}</label>
                  <input id="acc-password" name="password" type="password" required minLength={8} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
                </>
              )}
              <button className="main-button" type="submit">
                {mode === 'register' ? t('Создать аккаунт') : mode === 'forgot' ? t('Отправить письмо') : t('Войти')}
              </button>
            </form>
            <div className="account-tabs">
              {mode !== 'login' && <button className="mini-button" onClick={() => setMode('login')}>{t('Вход')}</button>}
              {mode !== 'register' && <button className="mini-button" onClick={() => setMode('register')}>{t('Регистрация')}</button>}
              {mode !== 'forgot' && <button className="mini-button" onClick={() => setMode('forgot')}>{t('Забыли пароль?')}</button>}
            </div>
          </section>
        )}

        {state === 'user' && (
          <>
            <section className="account-card">
              <h2><ShieldCheck size={17} /> {t('Профиль родителя')}</h2>
              <div className="account-row">
                <div>
                  <strong>{email || t('Загрузка…')}</strong>
                  <div className="meta">{t('Email родителя — единственный контакт; данные детей не отправляются третьим лицам.')}</div>
                </div>
                {verified
                  ? <span className="badge ok">{t('email подтверждён')}</span>
                  : <span className="badge warn">{t('email не подтверждён — проверьте почту')}</span>}
              </div>
              <div className="account-row">
                <div className="meta">{t('Больше возможностей (Premium) появятся после запуска подписок.')}</div>
                <button className="mini-button" onClick={logout}><LogOut size={13} /> {t('Выйти')}</button>
              </div>
            </section>

            <section className="account-card">
              <h2><Users size={17} /> {t('Детские профили')}</h2>
              <p className="sub">{t('Имя необязательно — можно использовать псевдоним. Возраст помогает подбирать сказки.')}</p>
              {children.map((c) => (
                <div className="account-row" key={c.id}>
                  <div>
                    <strong>{c.display_name || t('Без имени')}</strong>
                    <div className="meta">{t('Возраст')}: {c.age_group} · {t('Язык')}: {c.preferred_language.toUpperCase()}</div>
                  </div>
                  <div className="account-actions">
                    <button className="mini-button" onClick={() => { setEditingChild(c); setShowAddChild(true); }}>{t('Изменить')}</button>
                    <button className="mini-button danger" onClick={() => removeChild(c.id)} aria-label={t('Удалить')}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
              {!children.length && <p className="sub">{t('Профилей пока нет — добавьте первый.')}</p>}
              {!showAddChild && (
                <button className="mini-button" onClick={() => { setEditingChild(null); setShowAddChild(true); }}>
                  <UserPlus size={13} /> {t('Добавить профиль ребёнка')}
                </button>
              )}
              {showAddChild && (
                <form className="account-form" onSubmit={onChildSubmit}>
                  <label className="field-label" htmlFor="child-name">{t('Имя или псевдоним')} <span>{t('необязательно')}</span></label>
                  <input id="child-name" name="display_name" maxLength={40} defaultValue={editingChild?.display_name ?? ''} placeholder={t('Например: Соня')} />
                  <label className="field-label" htmlFor="child-age">{t('Возрастная группа')}</label>
                  <select id="child-age" name="age_group" defaultValue={editingChild?.age_group ?? '4-5'}>
                    <option value="2-3">2–3</option>
                    <option value="4-5">4–5</option>
                    <option value="6-8">6–8</option>
                  </select>
                  <label className="field-label" htmlFor="child-lang">{t('Язык сказок')}</label>
                  <select id="child-lang" name="preferred_language" defaultValue={editingChild?.preferred_language ?? 'ru'}>
                    <option value="ru">Русский</option>
                    <option value="uk">Українська</option>
                    <option value="en">English</option>
                  </select>
                  <div className="account-actions">
                    <button className="main-button" type="submit">{editingChild ? t('Сохранить') : t('Создать профиль')}</button>
                    <button className="back-button" type="button" onClick={() => { setShowAddChild(false); setEditingChild(null); }}>{t('Отмена')}</button>
                  </div>
                </form>
              )}
            </section>

            <AccountLibrary api={api} t={t} lang={lang} />
            <BillingPanel api={api} t={t} lang={lang} />
            <PrivacyCard api={api} t={t} />

            <section className="account-card">
              <h2><MonitorSmartphone size={17} /> {t('Активные сессии')}</h2>
              <p className="sub">{t('Завершайте сессии на устройствах, которыми больше не пользуетесь.')}</p>
              {sessions.map((s) => (
                <div className="account-row" key={s.id}>
                  <div>
                    <strong>{s.current ? t('Это устройство') : (s.user_agent || t('Неизвестное устройство')).slice(0, 60)}</strong>
                    <div className="meta">{new Date(s.created_at).toLocaleString(lang === 'ru' ? 'ru-RU' : lang === 'uk' ? 'uk-UA' : 'en-US')}</div>
                  </div>
                  {!s.current && <button className="mini-button danger" onClick={() => revokeSession(s.id)}>{t('Завершить')}</button>}
                </div>
              ))}
            </section>

            <section className="account-card">
              <h2><KeyRound size={17} /> {t('Смена пароля')}</h2>
              <form className="account-form" onSubmit={onChangePassword}>
                <label className="field-label" htmlFor="pw-old">{t('Текущий пароль')}</label>
                <input id="pw-old" name="old" type="password" required autoComplete="current-password" />
                <label className="field-label" htmlFor="pw-new">{t('Новый пароль')}</label>
                <input id="pw-new" name="new" type="password" required minLength={8} autoComplete="new-password" />
                <button className="main-button" type="submit">{t('Сменить пароль')}</button>
              </form>
            </section>

            <section className="account-card">
              <h2><Trash2 size={17} /> {t('Удаление аккаунта')}</h2>
              <p className="sub">{t('Все семейные данные будут удалены. Платёжные записи сохраняются только в объёме, требуемом законом.')}</p>
              <button className="mini-button danger" onClick={deleteAccount}>{t('Удалить аккаунт')}</button>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
