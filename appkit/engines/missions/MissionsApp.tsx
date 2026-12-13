'use client';
import { useEffect, useState } from 'react';
import type { Lang } from '../../i18n';
import { t } from '../../i18n';
import { load, save } from '../../lib/store';
import { AppShell } from '../../components/AppShell';
import { Mascot } from '../../components/Mascot';
import { Diploma } from '../../components/Diploma';
import { ProScreen } from '../../components/ProScreen';
import { ProgressBar, StepLine } from '../../components/ui';
import { EMERGENCY } from './emergency';

type Rec = Record<string, string>;
export type MissionsData = {
  slug: string; engine: 'missions';
  title: Rec; tagline: Rec; age: string; palette: Record<string, string>;
  images: Record<string, string>;
  steps: Array<{ id: string; image: string; title: Rec; text: Rec; emergency?: boolean }>;
  freeLevels: number;
  pro: { title: Rec; text: Rec; benefits: Rec[]; image: string };
  diploma: { title: Rec; text: Rec; image: string };
};

type Screen = 'intro' | 'step' | 'diploma' | 'pro';

export default function MissionsApp({ data, lang }: { data: MissionsData; lang: Lang }) {
  const [screen, setScreen] = useState<Screen>('intro');
  const [i, setI] = useState(0);
  const [done, setDone] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    setDone(load<number>(data.slug + ':done', 0));
    setI(load<number>(data.slug + ':step', 0));
  }, [data.slug]);

  const free = data.freeLevels;
  const total = data.steps.length;
  const go = (next: Screen, step = i) => { setScreen(next); setI(step); save(data.slug + ':step', step); };
  const next = () => {
    const completed = i + 1;
    if (completed > done) { setDone(completed); save(data.slug + ':done', completed); }
    if (completed === free) { setCelebrate(true); go('diploma'); return; }
    if (completed >= total) { go('intro', 0); return; }
    go('step', completed);
  };
  const restart = () => {
    setDone(0);
    save(data.slug + ':done', 0);
    go('step', 0);
  };
  const step = data.steps[Math.min(i, total - 1)];

  return (
    <AppShell lang={lang} title={data.title[lang]} tagline={data.tagline?.[lang]} age={data.age}
      palette={data.palette} mascot={data.images.mascot}>
      {screen === 'intro' && (
        <section className="ak-card ak-center">
          <Mascot src={data.images.mascot} alt="" />
          <h1 className="ak-h1">{data.title[lang]}</h1>
          <p className="ak-p">{data.tagline[lang]}</p>
          <ProgressBar value={done} max={free} />
          <p className="ak-sub">{t(lang, 'step')} {Math.min(done + 1, free)} {t(lang, 'of')} {free}</p>
          <button type="button" className="ak-btn wide" onClick={() => go('step', done >= free ? 0 : done)}>
            {done >= free ? t(lang, 'again') : done > 0 ? t(lang, 'welcomeBack') : t(lang, 'start')}
          </button>
          {done > 0 && (
            <>
              <div className="ak-rows" aria-label="steps">
                {data.steps.slice(0, done).map((s, k) => (
                  <button key={s.id} type="button" className="ak-chip" onClick={() => go('step', k)}>
                    <span aria-hidden="true">✔️</span>
                    <span>{k + 1}. {s.title[lang]}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="ak-btn ghost wide" onClick={restart}>
                {t(lang, 'replay')}
              </button>
            </>
          )}
        </section>
      )}

      {screen === 'step' && (
        <section className="ak-card">
          <StepLine lang={lang} index={i} total={free} kind="step" />
          <ProgressBar value={i} max={free} />
          <Mascot src={step.image} alt="" />
          <h2 className="ak-h2">{step.title[lang]}</h2>
          <p className="ak-p">{step.text[lang]}</p>
          {step.emergency && (
            <div className="ak-rows" aria-label="emergency">
              {EMERGENCY.map((c) => (
                <div className="ak-row" key={c.cc}>
                  <span aria-hidden="true">📞</span>
                  <span>{c.label[lang]}: {c.numbers.join(' · ')}</span>
                </div>
              ))}
            </div>
          )}
          <button type="button" className="ak-btn wide" onClick={next}>
            {i + 1 >= free ? t(lang, 'finish') : t(lang, 'next')}
          </button>
        </section>
      )}

      {screen === 'diploma' && (
        <Diploma lang={lang} slug={data.slug} sticker={data.images.sticker} data={{ ...data.diploma, image: celebrate ? data.images.celebrate : data.diploma.image }}
          onReplay={() => { setCelebrate(false); go('step', 0); }}
          onNext={() => go('pro')} nextLabel={t(lang, 'proTitle')} />
      )}

      {screen === 'pro' && (
        <ProScreen lang={lang} pro={{ ...data.pro, image: data.images.pro }} onBack={() => go('intro', 0)} />
      )}
    </AppShell>
  );
}
