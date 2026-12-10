// Маппинг точного возраста приложения в категории каталога TaleNook.
export const TALENOOK_AGES = ['3-5', '5-7', '7-10'];
function overlap(a, b) {
  const [a0, a1] = a.split('-').map(Number);
  const [b0, b1] = b.split('-').map(Number);
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0) + 1);
}
export function mapAge(exact) {
  if (!/^\d+-\d+$/.test(exact)) throw new Error(`некорректный возраст: ${exact}`);
  let best = TALENOOK_AGES[0], bestOv = -1;
  for (const c of TALENOOK_AGES) {
    const ov = overlap(exact, c);
    if (ov > bestOv) { best = c; bestOv = ov; }
  }
  return [best];
}
