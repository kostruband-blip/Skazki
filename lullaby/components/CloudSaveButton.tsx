'use client';
// «Сохранить в кабинет» (ЭТАП 6, аудио/UX): переносит локальную сказку в облачную
// библиотеку семьи через /api/v1/sync/import (идемпотентно по client_id).
// Без сессии — мягкая подсказка войти; доступ и права проверяет только сервер.
import { useState } from 'react';
import { CloudUpload, Check, LoaderCircle } from 'lucide-react';
import { toSyncImportPayload } from '@/lib/cloud-library';
import type { Story } from '@/lib/types';

function csrfToken(): string {
  if (typeof document === 'undefined') return '';
  const m = document.cookie.match(/(?:^|;\s*)lullaby_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

export default function CloudSaveButton({
  story,
  t,
  onNotice,
}: {
  story: Story;
  t: (s: string) => string;
  onNotice?: (message: string) => void;
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'auth' | 'unavailable'>('idle');

  async function save() {
    if (state === 'saving' || state === 'saved') return;
    setState('saving');
    try {
      const r = await fetch('/api/v1/sync/import', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken(),
        },
        body: JSON.stringify(toSyncImportPayload(story)),
      });
      if (r.status === 401) {
        setState('auth');
        onNotice?.(t('Войдите в кабинет, чтобы сохранять сказки в облаке.'));
        return;
      }
      // 503 — база данных не настроена: не обещаем невыполнимое, говорим прямо
      if (r.status === 503) {
        setState('unavailable');
        onNotice?.(t('Облачное сохранение пока недоступно: сервер не настроен. Сказка остаётся в этом браузере.'));
        return;
      }
      if (r.ok) {
        setState('saved');
        onNotice?.(t('Сказка сохранена в кабинете.'));
        return;
      }
      setState('idle');
      onNotice?.(t('Не удалось сохранить сказку. Попробуйте позже.'));
    } catch {
      setState('idle');
      onNotice?.(t('Не удалось сохранить сказку. Попробуйте позже.'));
    }
  }

  if (state === 'unavailable') {
    return (
      <span className="quiet-link" role="status">
        {t('Облачное сохранение недоступно')}
      </span>
    );
  }

  if (state === 'auth') {
    return (
      <a className="quiet-link" href="/account">
        {t('Войти в кабинет')}
      </a>
    );
  }

  if (state === 'saved') {
    return (
      <span>
        <span className="quiet-link fav-on" role="status">
          <Check size={15} /> {t('Сохранено в кабинете')}
        </span>{' '}
        <a className="quiet-link" href="/account">
          {t('Открыть библиотеку')}
        </a>
      </span>
    );
  }

  return (
    <button
      className="quiet-link"
      onClick={() => void save()}
      disabled={state === 'saving'}
      aria-live="polite"
    >
      {state === 'saving' ? (
        <LoaderCircle className="spin" size={15} />
      ) : (
        <CloudUpload size={15} />
      )}{' '}
      {t('Сохранить в кабинет')}
    </button>
  );
}
