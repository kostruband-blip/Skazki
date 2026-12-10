'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type { Lang } from '../i18n';
import { AgeBadge, paletteStyle } from './ui';
import { TaleNookBlock } from './TaleNookBlock';

type Props = {
  lang: Lang;
  title: string;
  tagline?: string;
  age: string;
  palette: Record<string, string>;
  mascot: string;
  children: ReactNode;
};

export function AppShell({ lang, title, tagline, age, palette, mascot, children }: Props) {
  return (
    <div className="ak-shell" style={paletteStyle(palette)}>
      <header className="ak-header">
        <div className="ak-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mascot} alt="" width={40} height={40} />
          <span>{title}</span>
        </div>
        <nav className="ak-lang" aria-label="Language">
          {(['ru', 'uk', 'en'] as Lang[]).map((l) => (
            <Link key={l} href={l === 'ru' ? '/' : `/${l}`} className={l === lang ? 'on' : ''} hrefLang={l}>
              {l.toUpperCase()}
            </Link>
          ))}
        </nav>
      </header>
      <main className="ak-main">
        <div className="ak-age-line">
          <AgeBadge lang={lang} age={age} />
          {tagline ? <span className="ak-sub">{tagline}</span> : null}
        </div>
        {children}
      </main>
      <footer className="ak-footer">
        <TaleNookBlock lang={lang} />
      </footer>
    </div>
  );
}
