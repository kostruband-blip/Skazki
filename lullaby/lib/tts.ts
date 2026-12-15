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

// F-15: общий deadline всей операции озвучки (maxDuration = 60с).
// Каждая часть получает таймаут = оставшееся время (с запасом на обработку),
// новая часть не начинается, если времени уже не хватает — вместо обрыва
// функции возвращается контролируемая ошибка.
export const TTS_TOTAL_BUDGET_MS = 55000;
export const TTS_PART_TIMEOUT_MS = 45000;
export const TTS_TIME_SLACK_MS = 1000;
export const TTS_MIN_PART_MS = 2000;

export function partTimeoutMs(remainingMs: number, maxMs = TTS_PART_TIMEOUT_MS, slack = TTS_TIME_SLACK_MS): number {
  return Math.min(maxMs, Math.max(0, remainingMs - slack));
}

export function canStartPart(remainingMs: number, minMs = TTS_MIN_PART_MS): boolean {
  return remainingMs >= minMs;
}

// F-15: последовательный синтез частей с общим deadline. synth получает таймаут
// части; медленный внешний запрос прерывается нашим таймером (двойная защита).
// Результат никогда не содержит неполный файл при ошибке — только ok/error.
export type SynthPart = (part: string, timeoutMs: number) => Promise<Uint8Array>;
export type TtsRunOk = { ok: true; data: Uint8Array; sentCalls: number };
export type TtsRunFail = { ok: false; kind: 'timeout' | 'error'; sentCalls: number };
export type TtsRunResult = TtsRunOk | TtsRunFail;

// F-21: таймаут части — отдельный класс ошибки, чтобы HTTP-слой различал
// timeout (504) и обычную ошибку провайдера (502)
export class PartTimeoutError extends Error {
  constructor() { super('part timeout'); this.name = 'PartTimeoutError'; }
}

// F-21: общий бюджет времени озвучки; env — только для тестов, не может
// превысить штатный лимит 55с (clamp сверху сохраняет ограничение маршрута)
export function ttsTotalBudgetMs(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.TTS_TOTAL_BUDGET_MS);
  if (!Number.isFinite(n)) return TTS_TOTAL_BUDGET_MS;
  return Math.min(TTS_TOTAL_BUDGET_MS, Math.max(500, Math.floor(n)));
}

function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { onTimeout(); reject(new PartTimeoutError()); }, ms);
    p.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

export async function synthesizeTts(
  plan: TtsPlan,
  synth: SynthPart,
  opts: { deadlineAt: number; now?: () => number; minPartMs?: number; slackMs?: number; partTimeoutMs?: number; abort?: (reason: string) => void },
): Promise<TtsRunResult> {
  const now = opts.now || Date.now;
  const buffers: Uint8Array[] = [];
  for (let i = 0; i < plan.parts.length; i++) {
    const remaining = opts.deadlineAt - now();
    if (!canStartPart(remaining, opts.minPartMs)) return { ok: false, kind: 'timeout', sentCalls: i };
    const timeout = partTimeoutMs(remaining, opts.partTimeoutMs, opts.slackMs);
    try {
      const buf = await withTimeout(synth(plan.parts[i], timeout), timeout, () => opts.abort?.('part timeout'));
      buffers.push(buf);
    } catch (e) {
      const timedOut = e instanceof PartTimeoutError || (e as Error)?.name === 'PartTimeoutError';
      return { ok: false, kind: timedOut ? 'timeout' : 'error', sentCalls: i + 1 };
    }
  }
  const total = buffers.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const b of buffers) { out.set(b, off); off += b.length; }
  return { ok: true, data: out, sentCalls: plan.parts.length };
}
