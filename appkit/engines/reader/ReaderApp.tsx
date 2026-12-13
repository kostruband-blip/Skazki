'use client';
import { useEffect, useState } from 'react';
import type { Lang } from '../../i18n';
import { t } from '../../i18n';
import { load, save, speak } from '../../lib/store';
import { AppShell } from '../../components/AppShell';
import { Mascot } from '../../components/Mascot';
import { Diploma } from '../../components/Diploma';
import { ProScreen } from '../../components/ProScreen';
import { ProgressBar, StepLine } from '../../components/ui';

type Rec = Record<string, string>;
export type ReaderData = {
  slug: string; engine: 'reader';
  title: Rec; tagline: Rec; age: string; palette: Record<string, string>;
  images: Record<string, string>;
  items: Array<{ id: string; image: string; word: Rec; syllables: Record<string, string[]>; text: Rec }>;
  freeLevels: number;
  pro: { title: Rec; text: Rec; benefits: Rec[]; image: string };
  diploma: { title: Rec; text: Rec; image: string };
};

type Screen = 'intro' | 'read' | 'diploma' | 'pro';

export default function ReaderApp({ data, lang }: { data: ReaderData; lang: Lang }) {
  const [screen, setScreen] = useState<Screen>('intro');
  const [i, setI] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [done, setDone] = useState(0);
  useEffect(() => { setDone(load<number>(data.slug + ':done', 0)); }, [data.slug]);

  const free = data.freeLevels;
  const total = data.items.length;
  const item = data.items[Math.min(i, total - 1)];
  const syls = item.syllables[lang] ?? item.syllables.ru;

  // done >= free — всё уже пройдено: начинаем заново, а не с последней страницы
  const start = () => { setScreen('read'); setI(done >= free ? 0 : done); setActive(null); };
  const next = () => {
    const completed = i + 1;
    if (completed > done) { setDone(completed); save(data.slug + ':done', completed); }
    if (completed === free) { setScreen('diploma'); return; }
    if (completed >= total) { setScreen('intro'); return; }
    setI(completed); setActive(null);
  };
  const tapSyl = (idx: number, syl: string) => {
    setActive(idx);
    speak(syl.replace('-', ''), lang);
  };

  return (
    <AppShell lang={lang} title={data.title[lang]} tagline={data.tagline?.[lang]} age={data.age}
      palette={data.palette} mascot={data.images.mascot}>
      {screen === 'intro' && (
        <section className="ak-card ak-center">
          <Mascot src={data.images.mascot} alt="" />
          <h1 className="ak-h1">{data.title[lang]}</h1>
          <p className="ak-p">{data.tagline[lang]}</p>
          <ProgressBar value={done} max={free} />
          <button type="button" className="ak-btn wide" onClick={start}>
            {done >= free ? t(lang, 'again') : done > 0 ? t(lang, 'welcomeBack') : t(lang, 'start')}
          </button>
        </section>
      )}

      {screen === 'read' && (
        <section className="ak-card">
          <StepLine lang={lang} index={i} total={free} kind="step" />
          <ProgressBar value={i} max={free} />
          <Mascot src={item.image} alt="" />
          <div className="ak-word">
            {syls.map((s, idx) => (
              <span key={idx} className={`ak-syl ${active === idx ? 'on' : ''}`}
                role="button" tabIndex={0} onClick={() => tapSyl(idx, s)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') tapSyl(idx, s); }}>
                {s}{idx < syls.length - 1 ? '·' : ''}
              </span>
            ))}
          </div>
          <p className="ak-sub ak-center">{t(lang, 'readHint')}</p>
          <p className="ak-p ak-center">{item.text[lang]}</p>
          <div className="ak-reactions">
            <button type="button" className="ak-btn ghost" onClick={() => speak(item.word[lang], lang)}>
              🔊 {t(lang, 'listen')}
            </button>
          </div>
          <button type="button" className="ak-btn wide" onClick={next}>
            {i + 1 >= free ? t(lang, 'finish') : t(lang, 'next')}
          </button>
        </section>
      )}

      {screen === 'diploma' && (
        <Diploma lang={lang} slug={data.slug} sticker={data.images.sticker}
          data={{ ...data.diploma, image: data.images.celebrate }}
          onReplay={() => { setScreen('read'); setI(0); setActive(null); }}
          onNext={() => setScreen('pro')} nextLabel={t(lang, 'proTitle')} />
      )}

      {screen === 'pro' && (
        <ProScreen lang={lang} pro={{ ...data.pro, image: data.images.pro }} onBack={() => setScreen('intro')} />
      )}
    </AppShell>
  );
}
