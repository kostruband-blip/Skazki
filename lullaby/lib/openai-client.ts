import OpenAI from 'openai';

// F-12: повторные отправки провайдеру запрещены. Каждая отправка должна
// тарифицироваться бюджетом ДО факта, поэтому SDK не должен повторять запросы
// скрытно: maxRetries: 0 — ровно одна отправка на логический вызов.
// Собственные повторы (если появятся) обязаны делать новый резерв бюджета.
export function createOpenAIClient(apiKey: string, fetchImpl?: typeof fetch): OpenAI {
  return new OpenAI({
    apiKey,
    timeout: 45000,
    maxRetries: 0, // F-12: не более одной отправки провайдеру на вызов
    // явный транспорт: глобальный fetch (в тестах — управляемый mock-провайдер)
    fetch: fetchImpl ?? globalThis.fetch,
  });
}
