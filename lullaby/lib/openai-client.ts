import OpenAI from 'openai';

// F-12: повторные отправки провайдеру запрещены. Каждая отправка должна
// тарифицироваться бюджетом ДО факта, поэтому SDK не должен повторять запросы
// скрытно: maxRetries: 0 — ровно одна отправка на логический вызов.
//
// Анти-привязка к поставщику (architecture.md §7): текст сказки можно генерировать
// не только OpenAI. У Google Gemini есть OpenAI-совместимый адрес API, поэтому
// достаточно сменить базовый адрес, ключ и имя модели — код роута при этом НЕ
// меняется (ограничение аудита F-27 соблюдено: /api/generate-story не тронут).
//
// По умолчанию (никаких новых переменных) поведение прежнее байт в байт: OpenAI,
// модель gpt-4o-mini, без обёрток. Переключение — только по решению владельца:
//   STORY_PROVIDER=gemini, GEMINI_API_KEY=<ключ AI Studio>, OPENAI_API_KEY=<тот же ключ>
// Необязательно: STORY_MODEL (см. ниже), OPENAI_BASE_URL (свой OpenAI-совместимый
// адрес: OpenRouter, Groq, свой прокси и т.п.), STORY_NAME_PROTECTION=off.
export type StoryProvider = 'openai' | 'gemini';
type Env = Record<string, string | undefined>;

export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
// Проверено по документации Google 2026-12-23:
//   • адрес OpenAI-совместимого API — generativelanguage.googleapis.com/v1beta/openai/;
//   • бесплатный уровень существует без карты, у gemini-helium и gemini-4-hydrogen
//     вход и выход на нём «Free of charge» (страница pricing);
//   • gemini-2.5-flash ОТКЛЮЧЁН 1 декабря 2026 — поэтому модель по умолчанию другая.
// Модель переопределяется переменной STORY_MODEL без правки кода: если Google её
// выведет, владелец меняет одну переменную в Vercel.
export const GEMINI_MODEL = 'gemini-helium';
export const OPENAI_MODEL = 'gpt-4o-mini';

/** Провайдер генерации текста сказки (по умолчанию — OpenAI, как было). */
export function storyProvider(env: Env = process.env): StoryProvider {
  return (env.STORY_PROVIDER || '').trim().toLowerCase() === 'gemini' ? 'gemini' : 'openai';
}

export function storyBaseUrl(env: Env = process.env): string | undefined {
  const custom = (env.OPENAI_BASE_URL || '').trim();
  if (custom) return custom;
  return storyProvider(env) === 'gemini' ? GEMINI_BASE_URL : undefined;
}

export function storyModel(env: Env = process.env): string {
  const custom = (env.STORY_MODEL || '').trim();
  if (custom) return custom;
  return storyProvider(env) === 'gemini' ? GEMINI_MODEL : OPENAI_MODEL;
}

/**
 * Ключ, которым реально пойдёт запрос к провайдеру сказок.
 * Для Gemini — GEMINI_API_KEY (если задан), иначе то, что передал роут.
 */
export function storyApiKey(passedKey: string, env: Env = process.env): string {
  if (storyProvider(env) === 'gemini') return (env.GEMINI_API_KEY || '').trim() || passedKey;
  return passedKey;
}

/** Озвучка нейросетью доступна только у OpenAI (у Gemini в этом проекте её нет). */
export function neuralTtsAvailable(env: Env = process.env): boolean {
  if (storyProvider(env) === 'gemini') return false;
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
  return storyProvider(env) === 'gemini';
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

/** Возвращает настоящее имя в текст сказки вместо метки. */
export function restoreName(text: string, name: string): string {
  if (!name) return text;
  // модель могла добавить к метке падежное окончание — убираем его, ставим имя
  return text.replace(/\[ИМЯ\](?:[а-яё]{1,2})?/giu, name);
}

type ChatParams = Parameters<OpenAI['chat']['completions']['create']>[0];

function needsWrapper(env: Env): boolean {
  return storyProvider(env) === 'gemini' || Boolean((env.OPENAI_BASE_URL || '').trim()) || Boolean((env.STORY_MODEL || '').trim());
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
  return wrapClient(client, provider, env);
}

// Обёртка нужна только для смены провайдера/модели: роут вызывает
// chat.completions.create({ model: 'gpt-4o-mini', … }) с жёстко заданной моделью,
// поэтому имя модели и адрес подменяются здесь, не трогая сам роут (F-27).
function wrapClient(client: OpenAI, provider: StoryProvider, env: Env): OpenAI {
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
        const res = await (client.chat.completions.create as (p: ChatParams, o?: unknown) => Promise<unknown>)(outgoing, options) as {
          choices?: { message?: { content?: string | null } }[];
        };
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
        // Gemini в этом проекте озвучку не даёт — честная ошибка вместо загадочного 401
        if (provider === 'gemini') throw new NeuralTtsUnavailableError();
        throw new Error('Озвучка нейросетью недоступна для выбранного провайдера.');
      },
    },
  };
  return new Proxy(client as object, {
    get(target, prop, receiver) {
      if (prop === 'chat') return chat;
      if (prop === 'audio' && provider === 'gemini') return audio;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as OpenAI;
}
