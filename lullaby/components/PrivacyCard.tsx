'use client';
// Приватность и данные в кабинете (ЭТАП 11, MASTER §11).
// Родитель может: выгрузить данные семьи (JSON), управлять согласиями (выдача/отзыв),
// стереть локальные данные браузера. Удаление аккаунта — отдельная секция кабинета.
import { useCallback, useEffect, useState } from 'react';
import { Download, Eraser, ShieldCheck } from 'lucide-react';

type Api = (path: string, method: string, body?: unknown) => Promise<Response>;

type Consent = { consent_type: string; policy_version: string; granted_at: string; revoked_at: string | null };

const CONSENT_LABELS: Record<string, string> = {
  data_processing: 'Обработка данных семьи',
  analytics: 'Анонимная аналитика продукта',
  marketing: 'Письма о новостях',
};

export default function PrivacyCard({ api, t }: { api: Api; t: (s: string) => string }) {
  const [consents, setConsents] = useState<Consent[]>([]);
  const [policy, setPolicy] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    const r = await api('/api/v1/consents', 'GET');
    if (r.ok) {
      const b = await r.json();
      setConsents(b.consents ?? []);
      setPolicy(String(b.policy_version ?? ''));
    }
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const active = (type: string) => consents.some((c) => c.consent_type === type && !c.revoked_at);

  async function toggleConsent(type: string) {
    setError(''); setNotice(''); setBusy(type);
    const r = active(type)
      ? await api(`/api/v1/consents/${type}/revoke`, 'POST')
      : await api('/api/v1/consents', 'POST', { consent_type: type, policy_version: policy, granted: true });
    setBusy('');
    if (!r.ok) {
      setError(t('Не удалось выполнить операцию. Попробуйте позже.'));
      return;
    }
    await reload();
    setNotice(t('Готово.'));
  }

  async function exportData() {
    setError(''); setNotice(''); setBusy('export');
    const r = await api('/api/v1/family/export', 'GET');
    setBusy('');
    if (!r.ok) {
      setError(t('Не удалось выполнить операцию. Попробуйте позже.'));
      return;
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sonny-shepot-export.json';
    a.click();
    URL.revokeObjectURL(url);
    setNotice(t('Готово.'));
  }

  function wipeLocal() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('lullaby')) localStorage.removeItem(key);
      }
      if (typeof caches !== 'undefined') {
        void caches.delete('lullaby-audio-v1');
      }
      setNotice(t('Локальные данные браузера удалены.'));
    } catch {
      setError(t('Не удалось выполнить операцию. Попробуйте позже.'));
    }
  }

  return (
    <section className="account-card" aria-label={t('Приватность и данные')}>
      <h2>
        <ShieldCheck size={17} /> {t('Приватность и данные')}
      </h2>
      <p className="sub">{t('Данные детей обрабатываются только для работы сервиса и не передаются третьим лицам.')}</p>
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
      <div className="account-actions">
        <button className="mini-button" disabled={!!busy} onClick={() => void exportData()}>
          <Download size={13} /> {t('Выгрузить данные семьи (JSON)')}
        </button>
        <button className="mini-button" onClick={wipeLocal}>
          <Eraser size={13} /> {t('Стереть локальные данные')}
        </button>
      </div>
      <div className="meta">{t('Согласия (выдаёт родитель; политика')}: {policy || '—'})</div>
      {(['data_processing', 'analytics', 'marketing'] as const).map((type) => (
        <div className="account-row" key={type}>
          <div>
            <strong>{t(CONSENT_LABELS[type])}</strong>
            <div className="meta">{active(type) ? t('дано') : t('отозвано/не дано')}</div>
          </div>
          <button className="mini-button" disabled={!!busy} onClick={() => void toggleConsent(type)}>
            {active(type) ? t('Отозвать') : t('Дать согласие')}
          </button>
        </div>
      ))}
      <p className="meta">{t('Черновики политик (privacy-policy, terms) требуют проверки юриста.')}</p>
    </section>
  );
}
