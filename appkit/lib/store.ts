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
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'uk' ? 'uk-UA' : lang === 'en' ? 'en-US' : 'ru-RU';
    u.rate = 0.9;
    window.speechSynthesis.speak(u);
  } catch { /* no voice */ }
}
