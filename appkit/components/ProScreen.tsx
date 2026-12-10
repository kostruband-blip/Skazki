'use client';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import config from '../config.json';

export type ProData = {
  title: Record<string, string>;
  text: Record<string, string>;
  benefits: Array<Record<string, string>>;
  image: string;
};

export function ProScreen({ lang, pro, onBack }: { lang: Lang; pro: ProData; onBack: () => void }) {
  return (
    <section className="ak-card ak-center" aria-label={t(lang, 'proTitle')}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ak-img sm" src={pro.image} alt="" width={260} height={200} />
      <h2 className="ak-h1">{pro.title[lang]}</h2>
      <p className="ak-p">{pro.text[lang]}</p>
      <div className="ak-rows" style={{ textAlign: 'left', margin: '14px 0' }}>
        {pro.benefits.map((b, i) => (
          <div className="ak-row" key={i}>
            <span aria-hidden="true">⭐</span>
            <span>{b[lang]}</span>
          </div>
        ))}
      </div>
      <a className="ak-btn wide" href={config.telegramUrl} target="_blank" rel="noopener noreferrer">
        {t(lang, 'proBtn')}
      </a>
      <p className="ak-note">{t(lang, 'proNote')}</p>
      <button type="button" className="ak-btn ghost wide" style={{ marginTop: 10 }} onClick={onBack}>
        {t(lang, 'back')}
      </button>
    </section>
  );
}
