// F-02: разбиение длинного текста для TTS без потери частей.
// F-04.3: план платной операции (внешние вызовы + символы) до её запуска.
export const TTS_CHUNK = 3800;
export const TTS_MAX_TEXT = 12000;
export const TTS_OVERHEAD_PER_CALL = 250;

export function splitText(text: string, chunk = TTS_CHUNK): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > chunk) {
    let cut = -1;
    for (let i = chunk; i > Math.floor(chunk * 0.4); i--) {
      const c = rest[i];
      if (c === '.' || c === '!' || c === '?' || c === '…' || c === '\n') { cut = i + 1; break; }
    }
    if (cut < 0) cut = chunk;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export type TtsPlan = { parts: string[]; calls: number; chars: number };
export function planTts(text: string, chunk = TTS_CHUNK): TtsPlan {
  const parts = splitText(text, chunk);
  return { parts, calls: parts.length, chars: text.length + TTS_OVERHEAD_PER_CALL * parts.length };
}
