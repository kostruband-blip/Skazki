// lib/capabilities.ts — что реально подключено на сервере (чистая функция, тестируется без HTTP).
//
// Зачем: интерфейс должен говорить правду ДО действия родителя, а не после ошибки.
// Например, при бесплатном Gemini сказки генерируются нейросетью, а озвучки нейросетью
// нет — плеер должен сразу предложить голос браузера, а не падать с «попробуйте ещё раз».
//
// Возвращаются ТОЛЬКО булевы признаки и названия режимов. Никаких ключей, адресов и прочих
// секретов здесь нет и быть не может (правило «секреты не в браузер»).
import { storyProvider, neuralTtsAvailable, nameProtectionEnabled } from './openai-client';
import { geminiKeys } from './gemini-dispatch';
import { imageGenEnabled } from './cover-provider';

export type Capabilities = {
  stories: 'ai' | 'assembled';
  tts: 'ai' | 'browser';
  accounts: boolean;
  covers: 'ai' | 'ready';
  /** Имя ребёнка не отправляется стороннему сервису (подставляется после ответа). */
  nameProtection: boolean;
};

export function capabilities(env: Record<string, string | undefined> = process.env): Capabilities {
  const provider = storyProvider(env);
  // Роут генерации включается по OPENAI_API_KEY (ограничение аудита F-27: роут не меняем),
  // плюс нужен ключ самого провайдера — иначе генерация невозможна и сказка собирается из фрагментов.
  const routeGate = Boolean((env.OPENAI_API_KEY || '').trim());
  const providerKey = provider === 'gemini' ? geminiKeys(env).length > 0 : routeGate;
  return {
    stories: routeGate && providerKey ? 'ai' : 'assembled',
    tts: neuralTtsAvailable(env) ? 'ai' : 'browser',
    accounts: Boolean((env.DATABASE_URL || '').trim()),
    covers: imageGenEnabled(env) && Boolean((env.DATABASE_URL || '').trim()) ? 'ai' : 'ready',
    nameProtection: nameProtectionEnabled(env),
  };
}
