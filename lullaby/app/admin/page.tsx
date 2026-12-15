'use client';
// /admin — админ-статистика (ЭТАП 9, MASTER §9.3). Косметический уровень доступа;
// реальные проверки — на сервере (ADMIN_EMAILS, /api/v1/admin/*). Без детских и
// персональных данных: только агрегаты и псевдонимные id.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, ScrollText, ShieldCheck, ArrowLeft } from 'lucide-react';
import { translate, type Language } from '@/lib/i18n';

type Stats = {
  families: { total: number; active_30d: number };
  accounts: { total: number; last_7d: number; last_30d: number };
  stories: { total: number; last_7d: number; last_30d: number; by_language: Record<string, number>; by_topic: Record<string, number> };
  audio: { assets: number; total_bytes: number };
  subscriptions: Record<string, number>;
  analytics: Record<string, number>;
  costs: { total_usd: number; by_operation: Record<string, number> };
  errors: { failed_webhooks: number; failed_logins_24h: number };
  storage: { db_bytes: number; top_tables: Array<{ table: string; total_bytes: number }> };
  jobs: { queued: number; running: number; done: number; failed: number; oldest_queued_seconds: number };
};

type AuditRow = {
  id: number;
  family_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  created_at: string;
};

async function api(path: string): Promise<Response> {
  return fetch(path, { credentials: 'include', headers: { 'content-type': 'application/json' } });
}

function Card({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="account-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function AdminPage() {
  const [lang, setLang] = useState<Language>('ru');
  const t = (s: string) => translate(lang, s);
  const [state, setState] = useState<'loading' | 'denied' | 'ok'>('loading');
  const [stats, setStats] = useState<Stats | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [actionFilter, setActionFilter] = useState('');

  const loadAudit = useCallback(
    async (action: string) => {
      const q = action ? `?action=${encodeURIComponent(action)}` : '';
      const r = await api(`/api/v1/admin/audit${q}`);
      if (r.ok) {
        const b = await r.json();
        setAudit(b.audit ?? []);
        setAuditTotal(Number(b.total ?? 0));
      }
    },
    [],
  );

  useEffect(() => {
    const saved = (localStorage.getItem('lullaby-ui-lang') as Language | null) || 'ru';
    setLang(saved);
    void (async () => {
      const r = await api('/api/v1/admin/stats');
      if (r.status === 403 || r.status === 401) {
        setState('denied');
        return;
      }
      if (r.ok) {
        setStats((await r.json()).stats);
        setState('ok');
        await loadAudit('');
      } else {
        setState('denied');
      }
    })();
  }, [loadAudit]);

  const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(1)} МБ`;

  return (
    <div className="site-shell">
      <div className="stars-bg" />
      <main className="account-wrap">
        <div className="account-head">
          <h1>
            <ShieldCheck size={22} style={{ color: 'var(--gold)', verticalAlign: '-3px' }} /> {t('Админ')} <em>{t('панель')}</em>
          </h1>
          <div className="account-actions">
            <Link href="/account" className="mini-button">
              <ArrowLeft size={13} /> {t('В кабинет')}
            </Link>
          </div>
        </div>

        {state === 'loading' && <p className="sub">{t('Загрузка…')}</p>}
        {state === 'denied' && (
          <section className="account-card">
            <p className="error" role="alert">
              {t('Доступ только администраторам.')}
            </p>
          </section>
        )}

        {state === 'ok' && stats && (
          <>
            <Card title={`${t('Семьи и аккаунты')}`}>
              <div className="meta">
                {t('Семьи')}: <strong>{stats.families.total}</strong> ({t('активных за 30 дней')}: {stats.families.active_30d})
                <br />
                {t('Аккаунты')}: <strong>{stats.accounts.total}</strong> (+{stats.accounts.last_7d} / 7 {t('дн')}, +{stats.accounts.last_30d} / 30 {t('дн')})
              </div>
            </Card>
            <Card title={`${t('Сказки и аудио')}`}>
              <div className="meta">
                {t('Сказки')}: <strong>{stats.stories.total}</strong> (+{stats.stories.last_7d} / 7 {t('дн')}, +{stats.stories.last_30d} / 30 {t('дн')})
                <br />
                {t('Языки')}: {Object.entries(stats.stories.by_language).map(([k, v]) => `${k}=${v}`).join(', ') || '—'}
                <br />
                {t('Аудио')}: {stats.audio.assets} ({mb(stats.audio.total_bytes)})
                <br />
                {t('Темы')}: {Object.entries(stats.stories.by_topic).map(([k, v]) => `${k}=${v}`).join(', ') || '—'}
              </div>
            </Card>
            <Card title={`${t('Подписки и расходы')}`}>
              <div className="meta">
                {t('Подписки')}: {Object.entries(stats.subscriptions).map(([k, v]) => `${k}=${v}`).join(', ') || '—'}
                <br />
                {t('Расходы на модели')}: <strong>${stats.costs.total_usd.toFixed(4)}</strong>
                {' '}({Object.entries(stats.costs.by_operation).map(([k, v]) => `${k}=${v.toFixed(4)}`).join(', ') || '—'})
                <br />
                {t('Ошибки')}: webhook failed = {stats.errors.failed_webhooks}, {t('неудачные входы за 24ч')} = {stats.errors.failed_logins_24h}
                <br />
                {t('Аналитика')}: {Object.entries(stats.analytics).map(([k, v]) => `${k}=${v}`).join(', ') || '—'}
              </div>
            </Card>
            <Card title={`${t('Обслуживание')}`}>
              <div className="meta">
                {t('База данных')}: <strong>{mb(stats.storage.db_bytes)}</strong>
                {' '}({stats.storage.top_tables.slice(0, 4).map((x) => `${x.table} ${mb(x.total_bytes)}`).join(', ') || '—'})
                <br />
                {t('Очередь задач')}: {t('в очереди')} = {stats.jobs.queued}, {t('выполняются')} = {stats.jobs.running}, {t('ошибок')} = {stats.jobs.failed}
                {' — '}{t('старейшая в очереди')} = {stats.jobs.oldest_queued_seconds} {t('сек')}
              </div>
            </Card>
            <Card title={<span><ScrollText size={15} /> {t('Журнал аудита')}</span>}>
              <div className="account-actions">
                <input
                  aria-label={t('Фильтр по действию')}
                  placeholder="billing."
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  style={{ maxWidth: 220 }}
                />
                <button className="mini-button" onClick={() => void loadAudit(actionFilter)}>
                  <BarChart3 size={13} /> {t('Показать')}
                </button>
                <span className="meta">{t('Всего')}: {auditTotal}</span>
              </div>
              {audit.map((r) => (
                <div className="account-row" key={r.id}>
                  <div>
                    <strong>{r.action}</strong>
                    <div className="meta">
                      {new Date(r.created_at).toLocaleString(lang === 'ru' ? 'ru-RU' : lang === 'uk' ? 'uk-UA' : 'en-US')} · {r.resource_type}
                      {r.resource_id ? ` · ${r.resource_id.slice(0, 8)}` : ''}
                    </div>
                  </div>
                  <span className="meta">{r.family_id ? r.family_id.slice(0, 8) : '—'}</span>
                </div>
              ))}
              {!audit.length && <p className="sub">{t('Записей нет.')}</p>}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
