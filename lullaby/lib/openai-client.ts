import OpenAI from 'openai';
import { generateContent as geminiGenerateContent, geminiKeys } from './gemini-dispatch';

// F-12: повторные отправки провайдеру запрещены. Каждая отправка должна
// тарифицироваться бюджетом ДО факта, поэтому SDK не должен повторять запросы
// скрытно: maxRetries: 0 — ровно одна отправка на логический вызов.
//
// Анти-привязка к поставщику (architecture.md §7): текст сказки можно генерировать
// не только OpenAI. Код роута при этом НЕ меняется (ограничение аудита F-27
// соблюдено: /api/generate-story не тронут) — подмена происходит здесь.
//
// Gemini подключается ТОЛЬКО по принципу фабрики (lib/gemini-dispatch.ts):
// нативный REST v1beta/models/{модель}:generateContent, заголовок x-goog-api-key,
// карусель «ключ × модель», динамический список моделей, паузы и липкий курсор.
// Никаких «совместимых адресов» и захардкоженных имён моделей.
//
// По умолчанию (никаких новых переменных) поведение прежнее байт в байт: OpenAI,
// модель gpt-4o-mini, без обёрток. Чтобы включить бесплатный Gemini, достаточно:
//   GEMINI_API_KEY=<ключ AI Studio> (+ GEMINI_API_KEY_2…5, GEMINI_KEY… — до восьми), плюс
//   OPENAI_API_KEY=<любая непустая строка> — «включатель» генерации в нетронутом роуте.
// STORY_PROVIDER больше НЕ нужен: провайдер определяется по наличию ключей Gemini.
// Необязательно: STORY_PROVIDER (явный выбор, если заданы ключи обоих провайдеров),
// OPENAI_BASE_URL (свой OpenAI-совместимый адрес для openai), STORY_NAME_PROTECTION=off.
export type StoryProvider = 'openai' | 'gemini';
type Env = Record<string, string | undefined>;

export const OPENAI_MODEL = 'gpt-4o-mini';
// Имя модели Gemini здесь НЕ задаётся: модели приходят из models.list (принцип фабрики).
// Проверено по документации Google 2026-12-23: бесплатный уровень есть и карта не нужна;
// gemini-2.5-flash отключён 1 декабря 2026 — поэтому имена моделей не хардкодятся.

/**
 * Провайдер генерации текста сказки.
 *
 * STORY_PROVIDER задавать НЕ обязательно: если в окружении есть хоть один ключ Gemini,
 * используется Gemini, иначе — OpenAI. Явное STORY_PROVIDER=gemini|openai всегда важнее
 * и нужно только для редкого случая, когда заданы ключи обоих провайдеров.
 */
export function storyProvider(env: Env = process.env): StoryProvider {
  const explicit = (env.STORY_PROVIDER || '').trim().toLowerCase();
  if (explicit === 'gemini' || explicit === 'openai') return explicit;
  return geminiKeys(env).length ? 'gemini' : 'openai';
}

export function storyBaseUrl(env: Env = process.env): string | undefined {
  // Gemini ходит своим диспетчером (нативный REST), поэтому базовый адрес SDK нужен
  // только для OpenAI-совместимых провайдеров.
  const custom = (env.OPENAI_BASE_URL || '').trim();
  return custom || undefined;
}

export function storyModel(env: Env = process.env): string {
  return (env.STORY_MODEL || '').trim() || OPENAI_MODEL;
}

/** Сколько ключей Gemini задано в окружении (0…8). Сами ключи не возвращаются. */
export function geminiKeyCount(env: Env = process.env): number {
  return geminiKeys(env).length;
}

/**
 * Ключ, которым реально пойдёт запрос к провайдеру сказок.
 * Для Gemini — GEMINI_API_KEY (если задан), иначе то, что передал роут.
 */
export function storyApiKey(passedKey: string, env: Env = process.env): string {
  if (storyProvider(env) === 'gemini') return geminiKeys(env)[0] || passedKey;
  return passedKey;
}

/**
 * Официальный ли это адрес OpenAI. Если задан свой OPENAI_BASE_URL (OpenRouter и любые
 * другие посредники), текст сказки уходит ТРЕТЬЕЙ СТОРОНЕ, а не в OpenAI.
 */
export function isOfficialOpenAI(env: Env = process.env): boolean {
  const custom = (env.OPENAI_BASE_URL || '').trim();
  if (!custom) return true;
  try { return new URL(custom).hostname.toLowerCase() === 'api.openai.com'; } catch { return false; }
}

/** Озвучка нейросетью есть только у самого OpenAI: у Gemini и у посредников её нет. */
export function neuralTtsAvailable(env: Env = process.env): boolean {
  if (storyProvider(env) === 'gemini') return false;
  if (!isOfficialOpenAI(env)) return false; // tts-1 есть только на api.openai.com
  return Boolean((env.OPENAI_API_KEY || '').trim());
}

/** Понятная ошибка озвучки, когда провайдер её не предоставляет. */
export class NeuralTtsUnavailableError extends Error {
  constructor() {
    super('Озвучка нейросетью не подключена. Используйте голос браузера в настройках плеера.');
    this.name = 'NeuralTtsUnavailableError';
  }
}

/** Убирает ```json … ``` вокруг ответа: некоторые провайдеры любят markdown. */
export function stripJsonFences(content: string): string {
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(content);
  return m ? m[1] : content;
}

// ─────────────────────────────────────────────────────────────────────────────
// Защита имени ребёнка при внешнем провайдере (мастер-требование №1:
// минимизация детских данных). Причина: на БЕСПЛАТНОМ уровне Google прямо
// указывает «Used to improve our products: Yes» (на платном — «No»), то есть
// присланный текст может использоваться для улучшения их продуктов. Наше имя
// ребёнка туда уходить не должно.
//
// Как это работает: имя заменяется меткой [ИМЯ] ДО отправки и возвращается в текст
// ПОСЛЕ ответа. Сказка по-прежнему personalised, но имя не покидает наш сервер.
// Для OpenAI (платный API, по условиям не обучается на данных API) поведение
// прежнее байт в байт — защита включается только для внешнего бесплатного
// провайдера и может быть выключена владельцем: STORY_NAME_PROTECTION=off.
// ─────────────────────────────────────────────────────────────────────────────
export const NAME_TOKEN = '[ИМЯ]';

export function nameProtectionEnabled(env: Env = process.env): boolean {
  if ((env.STORY_NAME_PROTECTION || '').trim().toLowerCase() === 'off') return false;
  if (storyProvider(env) === 'gemini') return true;
  // Текст уходит не в OpenAI, а третьей стороне (свой OPENAI_BASE_URL: OpenRouter и т.п.) —
  // имя ребёнка туда не отправляем (мастер-требование: минимизация детских данных).
  return !isOfficialOpenAI(env);
}

type Msg = { role?: string; content?: unknown };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Все падежные формы имени (грубо, но с запасом) — чтобы вычистить их из текста. */
export function nameForms(name: string): string[] {
  const n = name.trim();
  if (n.length < 2) return n ? [n] : [];
  const stem = /[аяоеиыуьй]$/i.test(n) ? n.slice(0, -1) : n;
  const endings = ['', 'а', 'я', 'и', 'ы', 'е', 'у', 'ю', 'ой', 'ей', 'ою', 'ею', 'ом', 'ем', 'ов', 'ев', 'ам', 'ям', 'ами', 'ями', 'ах', 'ях'];
  const forms = new Set<string>([n]);
  if (stem.length >= 2) for (const e of endings) forms.add(stem + e);
  return [...forms].filter((f) => f.length >= 2);
}

/**
 * Имя ребёнка из запроса: структурно (JSON профиля в пользовательском промпте)
 * либо из системного промпта («по имени …»).
 */
export function extractChildName(messages: Msg[]): string | null {
  for (const m of messages || []) {
    if (m?.role !== 'user' || typeof m.content !== 'string') continue;
    try {
      const parsed = JSON.parse(m.content) as { profile?: { name?: unknown } };
      const nm = parsed?.profile?.name;
      if (typeof nm === 'string' && nm.trim().length >= 2) return nm.trim();
    } catch { /* не JSON — не наш случай */ }
  }
  for (const m of messages || []) {
    if (m?.role !== 'system' || typeof m.content !== 'string') continue;
    const hit = /по имени\s+([\p{L}\p{M}'’-]{2,40})/u.exec(m.content);
    if (hit) return hit[1].trim();
  }
  return null;
}

/**
 * Убирает имя из произвольного текста. Заменяются только формы, начинающиеся
 * с заглавной буквы (имя как имя), поэтому обычные слова вроде «мир» не страдают.
 */
export function scrubName(text: string, name: string): string {
  const forms = nameForms(name);
  if (!forms.length) return text;
  const alts = forms.map((f) => escapeRe(f[0].toUpperCase() + f.slice(1))).sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\p{M}])(?:${alts.join('|')})(?![\\p{L}\\p{M}])`, 'gu');
  return text.replace(re, NAME_TOKEN);
}

const TOKEN_RULES = ' Имя героя в запросе заменено меткой [ИМЯ]. Используй метку [ИМЯ] в тексте сказки там, где нужно имя героя, строго в именительном падеже: не меняй в ней ни одной буквы, не добавляй окончаний и не склоняй (например: «[ИМЯ] улыбнулся и закрыл глазки»). После ответа метка будет заменена настоящим именем.';

/** Готовит сообщения к отправке: имя ребёнка не покидает наш сервер. */
export function anonymizeMessages(messages: Msg[]): { messages: Msg[]; name: string | null } {
  const name = extractChildName(messages);
  if (!name) return { messages, name: null };
  const out: Msg[] = (messages || []).map((m) => {
    if (typeof m?.content !== 'string') return m;
    let content = scrubName(m.content, name);
    // структурно: имя в JSON профиля заменяется всегда, независимо от регистра
    if (m.role === 'user') content = content.replace(/("name"\s*:\s*)"(?:[^"\\]|\\.)*"/, `$1"${NAME_TOKEN}"`);
    return { ...m, content };
  });
  const sysIdx = out.findIndex((m) => m.role === 'system');
  if (sysIdx >= 0 && typeof out[sysIdx].content === 'string') {
    out[sysIdx] = { ...out[sysIdx], content: (out[sysIdx].content as string) + TOKEN_RULES };
  }
  return { messages: out, name };
}

/**
 * Имя ребёнка с большой буквы — как принято в русском языке.
 *
 * Владелец прислал готовую сказку: «Его звали юра… юра был очень чутким». Имя
 * подставлялось ровно так, как его набрали в форме. В русском имя собственное
 * всегда пишется с прописной буквы, поэтому поднимаем первую букву каждой части:
 * «юра» → «Юра», «анна мария» → «Анна Мария», «жан-поль» → «Жан-Поль».
 */
export function normalizeChildName(raw: string): string {
  const name = (raw || '').trim();
  if (!name) return '';
  return name.replace(/(^|[\s\-–—])(\p{Ll})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Возвращает настоящее имя в текст сказки вместо метки. */
export function restoreName(text: string, name: string): string {
  if (!name) return text;
  const nice = normalizeChildName(name);
  // модель могла добавить к метке падежное окончание — убираем его, ставим имя
  return text.replace(/\[ИМЯ\](?:[а-яё]{1,2})?/giu, nice);
}

type ChatParams = Parameters<OpenAI['chat']['completions']['create']>[0];

function needsWrapper(env: Env): boolean {
  return storyProvider(env) === 'gemini' || Boolean((env.OPENAI_BASE_URL || '').trim()) || Boolean((env.STORY_MODEL || '').trim());
}

/** Достаёт system/user из сообщений в формате OpenAI. */
function splitMessages(messages: { role?: string; content?: unknown }[]): { system?: string; user: string } {
  let system: string | undefined;
  let user = '';
  for (const m of messages || []) {
    if (typeof m?.content !== 'string') continue;
    if (m.role === 'system') system = system ? system + '\n' + m.content : m.content;
    else if (m.role === 'user') user = user ? user + '\n' + m.content : m.content;
  }
  return { system, user };
}

export function createOpenAIClient(apiKey: string, fetchImpl?: typeof fetch, env: Env = process.env): OpenAI {
  const provider = storyProvider(env);
  const client = new OpenAI({
    apiKey: storyApiKey(apiKey, env),
    baseURL: storyBaseUrl(env),
    timeout: 45000,
    maxRetries: 0, // F-12: не более одной отправки провайдеру на вызов
    // явный транспорт: глобальный fetch (в тестах — управляемый mock-провайдер)
    fetch: fetchImpl ?? globalThis.fetch,
  });
  if (!needsWrapper(env)) return client; // прежнее поведение: OpenAI без обёрток
  return wrapClient(client, provider, env, fetchImpl ?? globalThis.fetch);
}

// Обёртка нужна только для смены провайдера/модели: роут вызывает
// chat.completions.create({ model: 'gpt-4o-mini', … }) с жёстко заданной моделью,
// поэтому имя модели и адрес подменяются здесь, не трогая сам роут (F-27).
function wrapClient(client: OpenAI, provider: StoryProvider, env: Env, fetchImpl: typeof fetch): OpenAI {
  const chat = {
    completions: {
      create: async (params: ChatParams, options?: unknown) => {
        let outgoing = { ...params, model: storyModel(env) } as ChatParams;
        let childName: string | null = null;
        if (nameProtectionEnabled(env)) {
          const anyParams = outgoing as unknown as { messages?: Msg[] };
          const anon = anonymizeMessages(anyParams.messages || []);
          childName = anon.name;
          outgoing = { ...outgoing, messages: anon.messages } as unknown as ChatParams;
        }
        const p = outgoing as unknown as {
          messages?: { role?: string; content?: unknown }[]; temperature?: number; max_tokens?: number;
        };
        let res: { choices?: { message?: { content?: string | null } }[]; usage?: { total_tokens?: number }; model?: string };
        if (provider === 'gemini') {
          // Принцип фабрики: нативный REST + карусель «ключ × модель».
          const { system, user } = splitMessages(p.messages || []);
          const out = await geminiGenerateContent({
            prompt: user,
            systemInstruction: system,
            temperature: typeof p.temperature === 'number' ? p.temperature : 0.1,
            maxOutputTokens: typeof p.max_tokens === 'number' ? p.max_tokens : 4096,
          }, env, fetchImpl);
          res = {
            model: out.model,
            usage: { total_tokens: out.totalTokens },
            choices: [{ message: { content: out.text } }],
          };
        } else {
          res = await (client.chat.completions.create as (pp: ChatParams, o?: unknown) => Promise<typeof res>)(outgoing, options);
        }
        let content = res?.choices?.[0]?.message?.content;
        if (typeof content === 'string') {
          if (content.includes('```')) content = stripJsonFences(content);
          if (childName) content = restoreName(content, childName);
          if (res.choices?.[0]?.message) res.choices[0].message.content = content;
        }
        return res;
      },
    },
  };
  const audio = {
    speech: {
      create: async () => {
        // Ни у Gemini, ни у посредников (OpenRouter и т.п.) озвучки в этом проекте нет —
        // честная ошибка вместо загадочного 404 или 401
        if (!neuralTtsAvailable(env)) throw new NeuralTtsUnavailableError();
        throw new Error('Озвучка нейросетью недоступна для выбранного провайдера.');
      },
    },
  };
  return new Proxy(client as object, {
    get(target, prop, receiver) {
      if (prop === 'chat') return chat;
      if (prop === 'audio' && !neuralTtsAvailable(env)) return audio;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as OpenAI;
}
