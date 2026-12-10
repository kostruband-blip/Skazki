import type { CSSProperties, ReactNode } from 'react';
import type { Lang } from '../i18n';
import { t } from '../i18n';

export function paletteStyle(p: Record<string, string>): CSSProperties {
  return {
    ['--ak-primary' as string]: p.primary || '#EA580C',
    ['--ak-bg' as string]: p.bg || '#FFF7ED',
    ['--ak-text' as string]: p.text || '#2B2B3A'
  } as CSSProperties;
}

export function AgeBadge({ lang, age }: { lang: Lang; age: string }) {
  const [a, b] = age.split('-');
  const label = lang === 'en' ? `Ages ${a}–${b}` : lang === 'uk' ? `${a}–${b} років` : `${a}–${b} лет`;
  return <span className="ak-badge">{label}</span>;
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="ak-progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

export function StepLine({ lang, index, total, kind }: { lang: Lang; index: number; total: number; kind: 'step' | 'question' }) {
  const label = kind === 'step' ? t(lang, 'step') : t(lang, 'question');
  return (
    <p className="ak-sub">
      {label} {index + 1} {t(lang, 'of')} {total}
    </p>
  );
}
