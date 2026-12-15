import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMetrikaLoader } from '../lib/analytics';

// Фейковый DOM: head с журналом добавленных скриптов
const fakeDom = () => {
  const appended: any[] = [];
  const doc = {
    createElement: (_t: string) => {
      const el: any = { src: '', async: false, removed: false, attrs: {} as Record<string, string> };
      el.setAttribute = (k: string, v: string) => { el.attrs[k] = v; };
      el.remove = () => { el.removed = true; const i = appended.indexOf(el); if (i >= 0) appended.splice(i, 1); };
      return el;
    },
    head: { appendChild: (el: any) => { appended.push(el); } },
  };
  return { doc, win: {} as Record<string, unknown>, appended };
};

test('F-14: accept → decline → accept — скрипт подключается заново, ym восстанавливается', () => {
  const { doc, win, appended } = fakeDom();
  const loader = createMetrikaLoader(win, doc, 114970007);

  // accept
  loader.load();
  assert.equal(loader.isLoaded(), true);
  assert.equal(appended.length, 1);
  assert.equal(typeof win.ym, 'function');
  const firstScript = appended[0];
  assert.equal(firstScript.attrs['data-lullaby-consent'], 'accepted');

  // decline
  loader.unload();
  assert.equal(loader.isLoaded(), false);
  assert.equal(appended.length, 0);
  assert.equal(firstScript.removed, true);
  assert.equal(typeof win.ym, 'function'); // заглушка — будущие события не отправляются
  const noop = win.ym as () => void;
  noop(); // не должно бросать

  // повторный accept — КЛЮЧЕВОЙ КЕЙС F-14: загрузка возобновляется
  loader.load();
  assert.equal(loader.isLoaded(), true);
  assert.equal(appended.length, 1);
  assert.notEqual(appended[0], firstScript); // новый скрипт
  assert.equal(typeof (win.ym as any).a, 'object'); // это stub с очередью, а не заглушка
  assert.ok(((win.ym as any).a as unknown[]).length >= 1); // init-вызов записан
});

test('повторный load без unload — идемпотентен (нет двойного скрипта)', () => {
  const { doc, win, appended } = fakeDom();
  const loader = createMetrikaLoader(win, doc, 1);
  loader.load();
  loader.load();
  assert.equal(appended.length, 1);
  assert.equal(loader.isLoaded(), true);
});

test('unload без load безопасен', () => {
  const { doc, win } = fakeDom();
  const loader = createMetrikaLoader(win, doc, 1);
  loader.unload();
  assert.equal(loader.isLoaded(), false);
});
