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

type Rec = Record<string, string>;
export type QuizData = {
  slug: string; engine: 'quiz';
  title: Rec; tagline: Rec; age: string; palette: Record<string, string>;
  images: Record<string, string>;
  questions: Array<{ id: string; image: string; q: Rec; options: Record<string, string[]>; correct: number }>;
  freeLevels: number;
  pro: { title: Rec; text: Rec; benefits: Rec[]; image: string };
  diploma: { title: Rec; text: Rec; image: string };
};

type Screen = 'intro' | 'quiz' | 'diploma' | 'pro';

export default function QuizApp({ data, lang }: { data: QuizData; lang: Lang }) {
  const [screen, setScreen] = useState<Screen>('intro');
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(0);
  useEffect(() => { setDone(load<number>(data.slug + ':done', 0)); }, [data.slug]);

  const free = data.freeLevels;
  const total = data.questions.length;
  const q = data.questions[Math.min(i, total - 1)];
  const opts = q.options[lang] ?? q.options.ru;

  // done >= free — всё уже пройдено: начинаем заново, а не с последней страницы
  const start = () => { setScreen('quiz'); setI(done >= free ? 0 : done); setPicked(null); setScore(0); };
  const choose = (idx: number) => {
    if (picked !== null) return;
    setPicked(idx);
    if (idx === q.correct) setScore((s) => s + 1);
  };
  const next = () => {
    const completed = i + 1;
    if (completed > done) { setDone(completed); save(data.slug + ':done', completed); }
    if (completed === free) { setScreen('diploma'); return; }
    if (completed >= total) { setScreen('intro'); return; }
    setI(completed); setPicked(null);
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

      {screen === 'quiz' && (
        <section className="ak-card">
          <StepLine lang={lang} index={i} total={free} kind="question" />
          <ProgressBar value={i} max={free} />
          <Mascot src={q.image} alt="" />
          <h2 className="ak-h2">{q.q[lang]}</h2>
          <div className="ak-options">
            {opts.map((o, idx) => (
              <button key={idx} type="button"
                className={`ak-btn ghost ak-opt ${picked === idx ? (idx === q.correct ? 'right' : 'wrong') : ''} ${picked !== null && idx === q.correct ? 'right' : ''}`}
                onClick={() => choose(idx)} disabled={picked !== null}>
                {o}
              </button>
            ))}
          </div>
          {picked !== null && (
            <div className="ak-reactions">
              <Mascot small src={picked === q.correct ? data.images.joy : data.images.mascot} alt="" />
              <p className="ak-p" role="status">
                {picked === q.correct ? t(lang, 'correct') : t(lang, 'almost')}
              </p>
            </div>
          )}
          <button type="button" className="ak-btn wide" onClick={next} disabled={picked === null}>
            {i + 1 >= free ? t(lang, 'finish') : t(lang, 'next')}
          </button>
        </section>
      )}

      {screen === 'diploma' && (
        <Diploma lang={lang} slug={data.slug} sticker={data.images.sticker}
          data={{ ...data.diploma, image: data.images.celebrate }}
          onReplay={() => { setScreen('quiz'); setI(0); setPicked(null); setScore(0); }}
          onNext={() => setScreen('pro')} nextLabel={t(lang, 'proTitle')} />
      )}

      {screen === 'pro' && (
        <ProScreen lang={lang} pro={{ ...data.pro, image: data.images.pro }} onBack={() => setScreen('intro')} />
      )}
    </AppShell>
  );
}
