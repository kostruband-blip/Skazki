// F-08: выбор пользователя по аналитике. По умолчанию аналитика НЕ загружается.
export type ConsentChoice = 'accepted' | 'declined';
export const CONSENT_KEY = 'lullaby.consent.v1';

type StoreLike = { getItem(key: string): string | null };

export function readConsent(store: StoreLike): ConsentChoice | null {
  try {
    const raw = store.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.choice === 'accepted' || parsed.choice === 'declined')) return parsed.choice;
    return null;
  } catch { return null; }
}

export function saveConsent(store: { setItem(key: string, value: string): void }, choice: ConsentChoice): void {
  store.setItem(CONSENT_KEY, JSON.stringify({ version: 1, choice, updatedAt: new Date().toISOString() }));
}

export function shouldLoadAnalytics(choice: ConsentChoice | null): boolean {
  return choice === 'accepted';
}
