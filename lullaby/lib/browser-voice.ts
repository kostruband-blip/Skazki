// Озвучка голосом браузера: почему сказка могла читаться молча.
//
// Жалоба владельца (2026-12-23): «картинка есть, но звука чтения нет». Причина —
// весь текст сказки отдавался браузеру ОДНОЙ речевой единицей. Демо-сказки короткие,
// поэтому дефект не всплывал; сказка от нейросети — 2500…5000 знаков, а Chromium на
// длинном тексте либо не начинает читать вовсе, либо обрывается через ~15 секунд
// и не присылает onend. Родитель видит «идёт воспроизведение», а тишина.
//
// Лечение: режем текст на короткие фразы и читаем их по очереди. Заодно появляется
// настоящий таймер прочитанного вместо вечных 0:00.

/** Максимальная длина одной речевой единицы. Больше — браузеры читают ненадёжно. */
export const SPEECH_CHUNK_MAX = 180;

/**
 * Режет текст сказки на короткие фразы для синтеза речи.
 * Сначала по предложениям, слишком длинные предложения — по запятым, потом по словам.
 * Пустые и пробельные куски выбрасываются, знаки препинания сохраняются.
 */
export function splitForSpeech(text: string, maxChars: number = SPEECH_CHUNK_MAX): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const limit = Math.max(40, maxChars);
  const sentences = clean.match(/[^.!?…]+[.!?…]*|[.!?…]+/g) || [clean];
  const out: string[] = [];
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (sentence.length <= limit) { out.push(sentence); continue; }
    // длинное предложение: сначала по запятым и тире, потом по словам
    let buffer = '';
    for (const part of sentence.split(/(?<=[,;:—–])\s+/)) {
      const piece = part.trim();
      if (!piece) continue;
      if (piece.length > limit) {
        if (buffer) { out.push(buffer); buffer = ''; }
        let wordLine = '';
        for (const word of piece.split(' ')) {
          if (!wordLine) { wordLine = word; continue; }
          if (wordLine.length + 1 + word.length <= limit) wordLine += ' ' + word;
          else { out.push(wordLine); wordLine = word; }
        }
        if (wordLine) buffer = wordLine;
        continue;
      }
      if (!buffer) { buffer = piece; continue; }
      if (buffer.length + 1 + piece.length <= limit) buffer += ' ' + piece;
      else { out.push(buffer); buffer = piece; }
    }
    if (buffer) out.push(buffer);
  }
  return out;
}

/** Средняя скорость чтения знаков в секунду для русской и украинской речи. */
const CHARS_PER_SECOND = 14;

/**
 * Примерная длительность чтения в секундах — нужна таймеру плеера.
 * Точной браузер не сообщает, поэтому считаем по числу знаков и скорости чтения.
 */
export function estimateSpeechSeconds(text: string, rate = 0.8): number {
  const chars = (text || '').replace(/\s+/g, ' ').trim().length;
  const speed = CHARS_PER_SECOND * (rate > 0 ? rate : 0.8);
  return Math.max(1, Math.round(chars / speed));
}

/** Сколько знаков уже прочитано после озвучивания первых `done` кусков. */
export function spokenChars(chunks: string[], done: number): number {
  return chunks.slice(0, Math.max(0, Math.min(done, chunks.length)))
    .reduce((sum, chunk) => sum + chunk.length + 1, 0);
}
