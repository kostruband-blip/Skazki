// F-03/F-11: ключ локального аудиокэша на SHA-256 (текст + голос + скорость + язык).
// Кэш браузерный (Cache Storage), не серверный и не общий между устройствами.
export async function audioCacheKey(
  text: string,
  voice: string,
  speed: number,
  language: string,
): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const input = new TextEncoder().encode(`${language}\u0000${voice}\u0000${speed}\u0000${text}`);
    const digest = await subtle.digest('SHA-256', input);
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `/__audio/${hex}`;
  } catch { return null; }
}
