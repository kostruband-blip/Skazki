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
export type TrainerData = {
  slug: string; engine: 'trainer';
  title: Rec; tagline: Rec; age: string; palette: Record<string, string>;
  images: Record<string, string>;
  cards: Array<{ id: string; image: string; letter: string | Rec; prompt: Rec; sound: Rec }>;
  freeLevels: number;
  pro: { title: Rec; text: Rec; benefits: Rec[]; image: string };
  diploma: { title: Rec; text: Rec; image: string };
};

type Screen = 'intro' | 'card' | 'diploma' | 'pro';

export default function TrainerApp({ data, lang }: { data: TrainerData; lang: Lang }) {
  const [screen, setScreen] = useState<Screen>('intro');
  const [i, setI] = useState(0);
  const [done, setDone] = useState(0);
  const [joy, setJoy] = useState(false);
  useEffect(() => { setDone(load<number>(data.slug + ':done', 0)); }, [data.slug]);

  const free = data.freeLevels;
  const total = data.cards.length;
  const card = data.cards[Math.min(i, total - 1)];

  // done >= free — всё уже пройдено: начинаем заново, а не с последней страницы
  const start = () => { setScreen('card'); setI(done >= free ? 0 : done); setJoy(false); };
  const repeat = () => {
    speak(card.sound[lang], lang);
    setJoy(true);
  };
  const next = () => {
    const completed = i + 1;
    if (completed > done) { setDone(completed); save(data.slug + ':done', completed); }
    setJoy(false);
    if (completed === free) { setScreen('diploma'); return; }
    if (completed >= total) { setScreen('intro'); return; }
    setI(completed);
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

      {screen === 'card' && (
        <section className="ak-card">
          <StepLine lang={lang} index={i} total={free} kind="step" />
          <ProgressBar value={i} max={free} />
          <Mascot src={card.image} alt="" />
          <p className="ak-word" aria-hidden="true">{typeof card.letter === 'string' ? card.letter : (card.letter[lang] ?? card.letter.ru)}</p>
          <h2 className="ak-h2 ak-center">{card.prompt[lang]}</h2>
          <p className="ak-p ak-center">{card.sound[lang]}</p>
          {joy && (
            <div className="ak-reactions" role="status">
              <Mascot small src={data.images.joy} alt="" />
              <p className="ak-p">{t(lang, 'moodJoy')}</p>
            </div>
          )}
          <div className="ak-reactions">
            <button type="button" className="ak-btn ghost" onClick={() => speak(card.sound[lang], lang)}>
              🔊 {t(lang, 'listen')}
            </button>
            <button type="button" className="ak-btn" onClick={repeat}>
              {t(lang, 'repeat')}
            </button>
          </div>
          <button type="button" className="ak-btn ghost wide" onClick={next}>
            {i + 1 >= free ? t(lang, 'finish') : t(lang, 'next')}
          </button>
        </section>
      )}

      {screen === 'diploma' && (
        <Diploma lang={lang} slug={data.slug} sticker={data.images.sticker}
          data={{ ...data.diploma, image: data.images.celebrate }}
          onReplay={() => { setScreen('card'); setI(0); setJoy(false); }}
          onNext={() => setScreen('pro')} nextLabel={t(lang, 'proTitle')} />
      )}

      {screen === 'pro' && (
        <ProScreen lang={lang} pro={{ ...data.pro, image: data.images.pro }} onBack={() => setScreen('intro')} />
      )}
    </AppShell>
  );
}
