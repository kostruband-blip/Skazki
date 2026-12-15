// F-04.1: безопасное определение IP клиента.
// Доверяем ТОЛЬКО значению, добавленному доверенным прокси (правый элемент
// X-Forwarded-For). Клиентские слева — недоверенные, они не влияют на идентичность.
// Если определить IP невозможно — общий бакет «unknown» (лимиты НЕ ослабляются).
export type IpInfo = { ip: string; trusted: boolean };

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6 = /^[0-9a-fA-F:]{2,45}$/;

export function isValidIp(v: string): boolean {
  if (!v || v.length > 45) return false;
  const m = IPV4.exec(v);
  if (m) return [m[1], m[2], m[3], m[4]].every((p) => Number(p) <= 255 && (p === '0' || !p.startsWith('0')));
  return IPV6.test(v) && (v.includes(':') || v === '::');
}

type HeaderReader = { get(name: string): string | null };

// trustedProxyHops: сколько элементов справа добавил доверенный прокси (по умолчанию 1).
export function resolveClientIp(headers: HeaderReader, trustedProxyHops = 1): IpInfo {
  const fwd = headers.get('x-forwarded-for') || '';
  const parts = fwd.split(',').map((s) => s.trim()).filter(Boolean);
  const hops = Math.max(1, Math.min(5, trustedProxyHops));
  // берём элемент, который добавил ближайший доверенный прокси: длина - hops
  const idx = parts.length - hops;
  const candidate = idx >= 0 ? parts[idx] : undefined;
  if (candidate && isValidIp(candidate)) return { ip: candidate, trusted: true };
  // заголовка нет или он некорректный — общий бакет, обхода через подмену нет
  return { ip: 'unknown', trusted: false };
}
