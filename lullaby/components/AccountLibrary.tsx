'use client';
// Семейная библиотека в личном кабинете (ЭТАП 6, аудио/UX).
// Список облачных сказок семьи, воспроизведение приватного аудио (cookie-сессия,
// сервер проверяет принадлежность), позиция прослушивания (возобновление),
// озвучка через существующий /api/generate-audio (F-27 не изменяется — только вызов).
// Здесь нет решений о доступе: все проверки прав выполняет сервер.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, Trash2, Mic2, LoaderCircle, LibraryBig, RotateCcw } from 'lucide-react';
import {
  formatTime,
  ttsSpeedFor,
  pickAudioAsset,
  resumeOffset,
  type AudioAssetBrief,
} from '@/lib/cloud-library';

type Api = (path: string, method: string, body?: unknown) => Promise<Response>;

type StoryRow = {
  id: string;
  title: string;
  language: string;
  topic: string;
  world: string | null;
  created_at: string;
};

type RowState = 'idle' | 'no-audio' | 'voicing';

const SAVE_INTERVAL_SEC = 5;

export default function AccountLibrary({ api, t, lang }: { api: Api; t: (s: string) => string; lang: string }) {
  const [stories, setStories] = useState<StoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentId = useRef<string | null>(null);
  const lastSaved = useRef(0);
  const pendingSeek = useRef(0);
  const mounted = useRef(true);

  const savePosition = useCallback(
    (storyId: string, finished = false) => {
      const a = audioRef.current;
      if (!a || currentId.current !== storyId) return;
      const sec = finished ? Math.max(0, Math.floor(a.currentTime)) : Math.floor(a.currentTime);
      if (!finished && sec <= 5) return;
      void api(`/api/v1/stories/${storyId}/position`, 'PUT', {
        position_sec: sec,
        finished,
      });
    },
    [api],
  );

  const stop = useCallback(
    (finished = false) => {
      const a = audioRef.current;
      if (a && currentId.current) {
        savePosition(currentId.current, finished);
        a.pause();
      }
      currentId.current = null;
      if (mounted.current) setPlayingId(null);
    },
    [savePosition],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      audioRef.current?.pause();
    };
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    const r = await api('/api/v1/stories?limit=50', 'GET');
    if (r.ok) {
      const b = await r.json();
      if (mounted.current) setStories(b.stories ?? []);
    } else if (mounted.current) {
      setError(t('Не удалось загрузить библиотеку.'));
    }
    if (mounted.current) setLoading(false);
  }, [api, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const startPlayback = useCallback(
    async (story: StoryRow, asset: AudioAssetBrief, fromSec: number) => {
      let a = audioRef.current;
      if (!a) {
        a = new Audio();
        audioRef.current = a;
        a.ontimeupdate = () => {
          if (!mounted.current) return;
          setProgress(a!.currentTime);
          const now = Math.floor(a!.currentTime);
          if (now - lastSaved.current >= SAVE_INTERVAL_SEC) {
            lastSaved.current = now;
            if (currentId.current) savePosition(currentId.current);
          }
        };
        a.onloadedmetadata = () => {
          setDuration(a!.duration || 0);
          if (pendingSeek.current > 0 && a!.currentTime < 1) {
            try {
              a!.currentTime = pendingSeek.current;
            } catch { /* отложенный seek применится после полной загрузки */ }
          }
        };
        a.onended = () => {
          if (currentId.current) savePosition(currentId.current, true);
          currentId.current = null;
          if (mounted.current) {
            setPlayingId(null);
            setProgress(0);
          }
        };
        a.onerror = () => {
          currentId.current = null;
          if (mounted.current) {
            setPlayingId(null);
            setError(t('Не удалось воспроизвести аудио. Попробуйте ещё раз.'));
          }
        };
      }
      a.src = `/api/v1/stories/${story.id}/audio/${asset.id}`;
      pendingSeek.current = fromSec;
      try {
        if (fromSec > 0) a.currentTime = fromSec;
      } catch { /* seek применится в onloadedmetadata */ }
      currentId.current = story.id;
      lastSaved.current = Math.floor(fromSec);
      setProgress(fromSec);
      setPlayingId(story.id);
      try {
        await a.play();
      } catch {
        if (mounted.current) {
          setPlayingId(null);
          currentId.current = null;
          setError(t('Не удалось воспроизвести аудио. Попробуйте ещё раз.'));
        }
      }
    },
    [savePosition, t],
  );

  const play = useCallback(
    async (story: StoryRow) => {
      setError('');
      if (playingId === story.id) {
        stop();
        return;
      }
      stop();
      const r = await api(`/api/v1/stories/${story.id}/audio`, 'GET');
      const assets: AudioAssetBrief[] = r.ok ? ((await r.json()).audio ?? []) : [];
      const asset = pickAudioAsset(assets, story.language);
      if (!asset) {
        setRowState((s) => ({ ...s, [story.id]: 'no-audio' }));
        return;
      }
      let from = 0;
      const p = await api(`/api/v1/stories/${story.id}/position`, 'GET');
      if (p.ok) from = resumeOffset((await p.json()).position_sec ?? 0);
      await startPlayback(story, asset, from);
    },
    [playingId, stop, api, startPlayback],
  );

  const narrate = useCallback(
    async (story: StoryRow) => {
      setError('');
      setRowState((s) => ({ ...s, [story.id]: 'voicing' }));
      try {
        const det = await api(`/api/v1/stories/${story.id}`, 'GET');
        if (!det.ok) throw new Error('story');
        const text: string = (await det.json()).story?.text ?? '';
        if (!text) throw new Error('empty');
        const speed = ttsSpeedFor(story.language);
        const r = await fetch('/api/generate-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: 'nova', speed }),
        });
        if (!r.ok) throw new Error('tts');
        const blob = await r.blob();
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result).split(',')[1] ?? '');
          fr.onerror = () => reject(new Error('read'));
          fr.readAsDataURL(blob);
        });
        if (!dataBase64) throw new Error('read');
        const up = await api(`/api/v1/stories/${story.id}/audio`, 'POST', {
          data_base64: dataBase64,
          voice: 'nova',
          language: story.language,
          speed,
        });
        if (!up.ok) throw new Error('upload');
        setRowState((s) => ({ ...s, [story.id]: 'idle' }));
        await play(story);
      } catch {
        if (mounted.current) {
          setRowState((s) => ({ ...s, [story.id]: 'no-audio' }));
          setError(t('Не удалось озвучить сказку. Попробуйте позже.'));
        }
      }
    },
    [api, play, t],
  );

  const remove = useCallback(
    async (story: StoryRow) => {
      if (!confirm(t('Удалить сказку? Это действие нельзя отменить.'))) return;
      if (currentId.current === story.id) stop();
      const r = await api(`/api/v1/stories/${story.id}`, 'DELETE');
      if (!r.ok) {
        setError(t('Не удалось удалить сказку.'));
        return;
      }
      await reload();
    },
    [api, reload, stop, t],
  );

  const dateFmt = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'uk' ? 'uk-UA' : 'en-US', {
        day: 'numeric',
        month: 'long',
      });
    } catch {
      return '';
    }
  };

  return (
    <section className="account-card" aria-label={t('Семейная библиотека')}>
      <h2>
        <LibraryBig size={17} /> {t('Семейная библиотека')}
      </h2>
      <p className="sub">{t('Сказки, сохранённые в кабинете, доступны на любом устройстве.')}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading && <p className="sub">{t('Загрузка…')}</p>}
      {!loading && stories.length === 0 && (
        <p className="sub">{t('В библиотеке пока нет сказок. Создайте сказку на главной и сохраните её в кабинет.')}</p>
      )}
      {stories.map((s) => {
        const isPlaying = playingId === s.id;
        const state = rowState[s.id] ?? 'idle';
        return (
          <div className="account-row" key={s.id}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong>{s.title}</strong>
              <div className="meta">
                {dateFmt(s.created_at)}
                {s.world ? ` · ${s.world}` : ''} · {s.language.toUpperCase()}
              </div>
              {isPlaying && (
                <div className="library-progress" aria-hidden="true">
                  <span style={{ width: `${duration ? (progress / duration) * 100 : 0}%` }} />
                </div>
              )}
              {isPlaying && (
                <div className="meta">
                  {formatTime(progress)} / {duration ? formatTime(duration) : '—:—'}
                </div>
              )}
            </div>
            <div className="account-actions">
              {state === 'voicing' ? (
                <span className="mini-button" aria-label={t('Озвучиваем сказку…')}>
                  <LoaderCircle className="spin" size={13} /> {t('Озвучиваем…')}
                </span>
              ) : state === 'no-audio' ? (
                <button className="mini-button" onClick={() => void narrate(s)}>
                  <Mic2 size={13} /> {t('Озвучить')}
                </button>
              ) : (
                <button className="mini-button" onClick={() => void play(s)} aria-label={isPlaying ? t('Пауза') : t('Слушать')}>
                  {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                  {isPlaying ? t('Пауза') : t('Слушать')}
                </button>
              )}
              {isPlaying && (
                <button
                  className="mini-button"
                  aria-label={t('Сначала')}
                  onClick={() => {
                    const a = audioRef.current;
                    if (a) {
                      a.currentTime = 0;
                      setProgress(0);
                    }
                  }}
                >
                  <RotateCcw size={13} />
                </button>
              )}
              <button className="mini-button danger" onClick={() => void remove(s)} aria-label={`${t('Удалить')} ${s.title}`}>
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
