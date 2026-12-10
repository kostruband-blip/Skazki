'use client';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import config from '../config.json';

export function TaleNookBlock({ lang }: { lang: Lang }) {
  return (
    <section className="ak-cross" aria-label={t(lang, 'talenookTitle')}>
      <h3>{t(lang, 'talenookTitle')}</h3>
      <p className="ak-sub">{t(lang, 'talenookText')}</p>
      <div className="ak-links">
        <a href={config.talenookUrl} target="_blank" rel="noopener noreferrer">
          TaleNook →
        </a>
        <p className="ak-sub" style={{ margin: '6px 0 0' }}>{t(lang, 'moreApps')}</p>
        {config.crosslinks.map((c) => (
          <a key={c.url} href={c.url} target="_blank" rel="noopener noreferrer">
            {c.title[lang]} →
          </a>
        ))}
      </div>
    </section>
  );
}
