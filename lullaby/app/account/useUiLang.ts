'use client';
// Хук языка интерфейса кабинета: общий с главной приложением выбор (localStorage).
import { useEffect, useState } from 'react';
import { translate, type Language } from '@/lib/i18n';

export function useUiLang(): { lang: Language; t: (s: string) => string } {
  const [lang, setLang] = useState<Language>('ru');
  useEffect(() => {
    const saved = localStorage.getItem('lullaby-ui-lang') as Language | null;
    if (saved === 'ru' || saved === 'uk' || saved === 'en') setLang(saved);
  }, []);
  return { lang, t: (s: string) => translate(lang, s) };
}
