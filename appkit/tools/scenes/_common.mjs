export function eyes(cx, cy, gap = 17, r = 9) {
  return `<circle cx="${cx - gap}" cy="${cy}" r="${r}" fill="#2B2B3A"/><circle cx="${cx + gap}" cy="${cy}" r="${r}" fill="#2B2B3A"/><circle cx="${cx - gap + 3}" cy="${cy - 3}" r="3" fill="#fff"/><circle cx="${cx + gap + 3}" cy="${cy - 3}" r="3" fill="#fff"/>`;
}
export function smile(cx, cy, w = 24) {
  return `<path d="M${cx - w / 2} ${cy} Q${cx} ${cy + 12} ${cx + w / 2} ${cy}" stroke="#2B2B3A" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}
export function happyEyes(cx, cy, gap = 17) {
  return `<path d="M${cx - gap - 8} ${cy} Q${cx - gap} ${cy - 10} ${cx - gap + 8} ${cy}" stroke="#2B2B3A" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M${cx + gap - 8} ${cy} Q${cx + gap} ${cy - 10} ${cx + gap + 8} ${cy}" stroke="#2B2B3A" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}
export function bg(sky, ground) {
  return `<rect x="0" y="0" width="400" height="300" fill="${sky}"/><ellipse cx="200" cy="300" rx="230" ry="60" fill="${ground}"/>`;
}
export function confetti(colors) {
  const pts = [[60, 50], [340, 60], [90, 210], [320, 220], [200, 34], [40, 130], [360, 140]];
  return pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="7" fill="${colors[i % colors.length]}"/>`).join('');
}
export function stickerFrame(inner) {
  return `<circle cx="200" cy="150" r="120" fill="#FFF7ED" stroke="#EA580C" stroke-width="8"/>${inner}`;
}
