// F-14: жизненный цикл загрузчика Яндекс Метрики.
// load() обязан повторно подключать скрипт после unload(): наличие window.ym
// НЕ является признаком загрузки (после выгрузки там заглушка).
export type MetrikaLoader = {
  load: () => void;
  unload: () => void;
  isLoaded: () => boolean;
};

export function createMetrikaLoader(win: any, doc: any, id: number): MetrikaLoader {
  let loaded = false;
  let script: { remove: () => void } | null = null;
  return {
    load() {
      if (loaded) return;
      loaded = true;
      const w = win as Record<string, unknown>;
      // пересоздаём stub ВСЕГДА: после unload() там может быть no-op заглушка
      const stub = function (...args: unknown[]) {
        const fn = stub as unknown as { a?: unknown[] };
        fn.a = fn.a || [];
        fn.a.push(args);
      };
      (stub as unknown as { l?: number }).l = Date.now();
      w.ym = stub;
      const el = doc.createElement('script');
      el.src = 'https://mc.yandex.ru/metrika/tag.js';
      el.async = true;
      el.setAttribute = el.setAttribute || (() => {});
      el.setAttribute('data-lullaby-consent', 'accepted');
      doc.head.appendChild(el);
      script = el;
      const q = (...args: unknown[]) => (stub as unknown as (...a: unknown[]) => void)(...args);
      q(id, 'init', { clickmap: false, trackLinks: false, accurateTrackBounce: true, webvisor: false });
    },
    unload() {
      const w = win as Record<string, unknown>;
      // будущие события больше не отправляются; уже отправленные хиты отозвать нельзя (см. README)
      w.ym = () => {};
      if (script) { try { script.remove(); } catch {} script = null; }
      loaded = false;
    },
    isLoaded: () => loaded,
  };
}
