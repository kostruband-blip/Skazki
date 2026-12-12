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
    const synth = window.speechSynthesis;
    const tag = lang === 'uk' ? 'uk-UA' : lang === 'en' ? 'en-US' : 'ru-RU';
    const norm = (s: string) => s.replace('_', '-').toLowerCase();
    const pickVoice = () => {
      const voices = synth.getVoices();
      return voices.find((v) => norm(v.lang) === norm(tag))
        || voices.find((v) => norm(v.lang).startsWith(tag.slice(0, 2)))
        || null;
    };
    const run = () => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = tag;
      u.rate = 0.9;
      // Голос выбираем ПОСЛЕДНЕЙ свежей выборкой и ставим ДО speak: иначе
      // Chrome берёт системный голос по умолчанию («wa» читает «дабл-ю эй»).
      const voice = pickVoice();
      if (voice) u.voice = voice;
      synth.speak(u);
    };
    const start = () => {
      if (synth.speaking || synth.pending) {
        // После cancel() Chrome может уронить фразу системному голосу — даём паузу.
        synth.cancel();
        window.setTimeout(run, 80);
      } else {
        run();
      }
    };
    if (synth.getVoices().length) {
      start();
    } else {
      // Chrome: список голосов грузится асинхронно — ждём и выбираем явно.
      let tries = 0;
      const poll = window.setInterval(() => {
        tries += 1;
        if (synth.getVoices().length || tries > 25) {
          window.clearInterval(poll);
          start();
        }
      }, 100);
    }
  } catch { /* no voice */ }
}
