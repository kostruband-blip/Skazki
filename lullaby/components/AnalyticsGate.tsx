'use client';
// F-08: аналитика (Яндекс Метрика) загружается ТОЛЬКО после согласия пользователя.
// По умолчанию и при отказе скрипты не загружаются и события не отправляются.
import { useCallback, useEffect, useRef, useState } from 'react';
import { translate, type Language } from '@/lib/i18n';
import { readConsent, saveConsent, shouldLoadAnalytics, type ConsentChoice } from '@/lib/consent';

const METRIKA_ID = 114970007;
let loadedAny = false;

function loadMetrika() {
  if (typeof window === 'undefined' || loadedAny) return;
  loadedAny = true;
  const w = window as unknown as Record<string, unknown>;
  if (!w.ym) {
    w.ym = function (...args: unknown[]) {
      const fn = w.ym as unknown as { a?: unknown[] };
      fn.a = fn.a || [];
      fn.a.push(args);
    };
    (w.ym as unknown as { l?: number }).l = Date.now();
    const script = document.createElement('script');
    script.src = 'https://mc.yandex.ru/metrika/tag.js';
    script.async = true;
    script.setAttribute('data-lullaby-consent', 'accepted');
    document.head.appendChild(script);
    const q = (...args: unknown[]) => (w.ym as unknown as (...a: unknown[]) => void)(...args);
    q(METRIKA_ID, 'init', { clickmap: false, trackLinks: false, accurateTrackBounce: true, webvisor: false });
  }
}

function unloadMetrika() {
  if (typeof window === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  // будущие события больше не отправляются; уже отправленные хиты отозвать нельзя (см. README)
  w.ym = () => {};
  const script = document.querySelector('script[data-lullaby-consent="accepted"]');
  if (script) script.remove();
  loadedAny = false;
}

export default function AnalyticsGate() {
  const [choice, setChoice] = useState<ConsentChoice | null>(null);
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Language>('ru');
  const loaded = useRef(false);
  const t = useCallback((text: string) => translate(language, text), [language]);

  useEffect(() => {
    try { const saved = localStorage.getItem('lullaby.language'); if (saved === 'ru' || saved === 'uk' || saved === 'en') setLanguage(saved); } catch {}
    try { setChoice(readConsent(localStorage)); } catch {}
  }, []);

  useEffect(() => {
    const openDialog = () => setOpen(true);
    window.addEventListener('lullaby:consent-open', openDialog);
    return () => window.removeEventListener('lullaby:consent-open', openDialog);
  }, []);

  // Скрипт аналитики — только при явном согласии
  useEffect(() => {
    if (shouldLoadAnalytics(choice)) { if (!loaded.current) { loaded.current = true; try { loadMetrika(); } catch {} } }
    else if (choice === 'declined') { loaded.current = false; try { unloadMetrika(); } catch {} }
  }, [choice]);

  const decide = (value: ConsentChoice) => {
    try { saveConsent(localStorage, value); } catch {}
    setChoice(value);
    setOpen(false);
  };

  const undecided = choice === null;
  if (!undecided && !open) return null;

  return (
    <div className="consent-banner" role="dialog" aria-modal="false" aria-label={t('Настройки аналитики')}>
      <p>{t('Мы используем Яндекс Метрику, чтобы понимать, как сайт помогает семьям. Имена, сказки и профили не передаются.')}</p>
      <div className="consent-actions">
        {choice !== 'accepted' && <button className="main-button consent-yes" onClick={() => decide('accepted')}>{t('Принять')}</button>}
        {choice !== 'declined' && <button className="consent-no" onClick={() => decide('declined')}>{t('Отказаться')}</button>}
        {choice !== null && <button className="consent-no" onClick={() => setOpen(false)}>{t('Закрыть')}</button>}
      </div>
    </div>
  );
}
