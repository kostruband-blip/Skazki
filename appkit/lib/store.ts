'use client';
export function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem('ak:' + key); return raw ? (JSON.parse(raw) as T) : fallback; }
  catch { return fallback; }
}
export function save(key: string, value: unknown): void {
  try { localStorage.setItem('ak:' + key, JSON.stringify(value)); } catch { /* private mode */ }
}
export function speak(text: string, lang: string): void {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const tag = lang === 'uk' ? 'uk-UA' : lang === 'en' ? 'en-US' : 'ru-RU';
    const u = new SpeechSynthesisUtterance(text);
    u.lang = tag;
    u.rate = 0.9;
    const choose = () => {
      const voices = window.speechSynthesis.getVoices();
      const norm = (s: string) => s.replace('_', '-').toLowerCase();
      const exact = voices.find((v) => norm(v.lang) === norm(tag));
      const pref = exact || voices.find((v) => norm(v.lang).startsWith(tag.slice(0, 2)));
      if (pref) u.voice = pref;
      window.speechSynthesis.speak(u);
    };
    if (window.speechSynthesis.getVoices().length) {
      choose();
    } else {
      // Chrome: список голосов грузится асинхронно — без выбора молча берётся
      // системный голос по умолчанию («w» тогда читают «дабл-ю»). Ждём и выбираем явно.
      let tries = 0;
      const poll = window.setInterval(() => {
        tries += 1;
        if (window.speechSynthesis.getVoices().length || tries > 25) {
          window.clearInterval(poll);
          choose();
        }
      }, 100);
    }
  } catch { /* no voice */ }
}
