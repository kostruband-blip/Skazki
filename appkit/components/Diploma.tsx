'use client';
import { useEffect, useState } from 'react';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import config from '../config.json';
import { load, save } from '../lib/store';

export type DiplomaData = {
  title: Record<string, string>;
  text: Record<string, string>;
  image: string;
};

export function Diploma({ lang, slug, data, sticker, onNext, nextLabel, onReplay }: {
  lang: Lang; slug: string; data: DiplomaData; sticker?: string; onNext: () => void; nextLabel?: string; onReplay?: () => void;
}) {
  const [name, setName] = useState('');
  useEffect(() => { setName(load<string>(slug + ':name', '')); }, [slug]);
  const update = (v: string) => { setName(v.slice(0, 24)); save(slug + ':name', v.slice(0, 24)); };
  return (
    <section className="ak-card ak-center" aria-label={t(lang, 'diplomaFor')}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ak-img sm" src={data.image} alt="" width={260} height={200} />
      {sticker ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ak-img sm" src={sticker} alt="" width={160} height={120} style={{ maxWidth: 160 }} />
      ) : null}
      <div className="ak-diploma" style={{ marginTop: 14 }}>
        <h2 className="ak-h2">{data.title[lang]}</h2>
        <p className="ak-p">{data.text[lang]}</p>
        <p className="ak-sub">{t(lang, 'diplomaFor')}</p>
        <div className="name" data-ym-hide-content>{name || '—'}</div>
        <label className="ak-sub" htmlFor={`name-${slug}`}>{t(lang, 'diplomaNamePlaceholder')}</label>
        <input
          id={`name-${slug}`} className="ak-input" value={name} maxLength={24} autoComplete="off"
          placeholder={t(lang, 'diplomaNamePlaceholder')} data-ym-hide-content data-ym-disable-keys
          onChange={(e) => update(e.target.value)}
        />
        <p className="ak-note">{t(lang, 'diplomaSaved')}</p>
        <a className="ak-btn wide" style={{ marginTop: 12 }} href={config.telegramUrl} target="_blank" rel="noopener noreferrer">
          {t(lang, 'diplomaPrint')}
        </a>
      </div>
      {onReplay ? (
        <button type="button" className="ak-btn wide" style={{ marginTop: 14 }} onClick={onReplay}>
          {t(lang, 'replay')}
        </button>
      ) : null}
      <button type="button" className="ak-btn ghost wide" style={{ marginTop: 14 }} onClick={onNext}>
        {nextLabel ?? t(lang, 'next')}
      </button>
    </section>
  );
}
