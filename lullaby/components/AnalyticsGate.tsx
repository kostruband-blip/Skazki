'use client';
// F-08/F-14: аналитика (Яндекс Метрика) загружается ТОЛЬКО после согласия пользователя.
// Жизненный цикл accept → decline → accept корректно перезапускает скрипт (lib/analytics.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { translate, type Language } from '@/lib/i18n';
import { readConsent, saveConsent, shouldLoadAnalytics, type ConsentChoice } from '@/lib/consent';
import { createMetrikaLoader, type MetrikaLoader } from '@/lib/analytics';

const METRIKA_ID = 114970007;

export default function AnalyticsGate() {
  const [choice, setChoice] = useState<ConsentChoice | null>(null);
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Language>('ru');
  const loader = useRef<MetrikaLoader | null>(null);
  const t = useCallback((text: string) => translate(language, text), [language]);

  const getLoader = () => {
    if (!loader.current && typeof window !== 'undefined' && typeof document !== 'undefined') {
      loader.current = createMetrikaLoader(window, document, METRIKA_ID);
    }
    return loader.current;
  };

  useEffect(() => {
    try { const saved = localStorage.getItem('lullaby.language'); if (saved === 'ru' || saved === 'uk' || saved === 'en') setLanguage(saved); } catch {}
    try { setChoice(readConsent(localStorage)); } catch {}
  }, []);

  useEffect(() => {
    const openDialog = () => setOpen(true);
    window.addEventListener('lullaby:consent-open', openDialog);
    return () => window.removeEventListener('lullaby:consent-open', openDialog);
  }, []);

  // Скрипт аналитики — только при явном согласии; при отказе — выгрузка
  useEffect(() => {
    const l = getLoader();
    if (!l) return;
    if (shouldLoadAnalytics(choice)) { try { l.load(); } catch {} }
    else if (choice === 'declined' && l.isLoaded()) { try { l.unload(); } catch {} }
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
