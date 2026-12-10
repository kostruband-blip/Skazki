import { eyes, smile, happyEyes, bg, confetti, stickerFrame } from './_common.mjs';

const SKY = '#EFF6FF', GROUND = '#BFDBFE', LION = '#FBBF24', MANE = '#F59E0B', BLUE = '#2563EB';
const lion = `
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#93C5FD"/>
<ellipse cx="200" cy="212" rx="72" ry="58" fill="${LION}"/>
<circle cx="200" cy="132" r="74" fill="${MANE}"/>
<circle cx="200" cy="136" r="52" fill="${LION}"/>
<circle cx="162" cy="94" r="16" fill="${MANE}"/><circle cx="238" cy="94" r="16" fill="${MANE}"/>
${eyes(200, 128, 20, 9)}
<ellipse cx="200" cy="150" rx="10" ry="8" fill="#7C2D12"/>
${smile(200, 164, 24)}
<circle cx="174" cy="158" r="8" fill="#FCA5A5" opacity="0.8"/><circle cx="226" cy="158" r="8" fill="#FCA5A5" opacity="0.8"/>
<path d="M148 244 q-24 6 -30 -16" stroke="${LION}" stroke-width="12" fill="none" stroke-linecap="round"/>`;

const scenes = {
  'hero-mascot': `${bg(SKY, GROUND)}${lion}`,
  'mascot-joy': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#93C5FD"/>
<ellipse cx="200" cy="212" rx="72" ry="58" fill="${LION}"/>
<circle cx="200" cy="132" r="74" fill="${MANE}"/>
<circle cx="200" cy="136" r="52" fill="${LION}"/>
<circle cx="162" cy="94" r="16" fill="${MANE}"/><circle cx="238" cy="94" r="16" fill="${MANE}"/>
${happyEyes(200, 126, 20)}
<ellipse cx="200" cy="152" rx="10" ry="8" fill="#7C2D12"/>
<path d="M182 166 Q200 184 218 166 Z" fill="#7C2D12"/>
${confetti(['#2563EB', '#FBBF24', '#93C5FD'])}`,
  'mascot-support': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#93C5FD"/>
<ellipse cx="200" cy="212" rx="72" ry="58" fill="${LION}"/>
<circle cx="200" cy="132" r="74" fill="${MANE}"/>
<circle cx="200" cy="136" r="52" fill="${LION}"/>
<circle cx="162" cy="94" r="16" fill="${MANE}"/><circle cx="238" cy="94" r="16" fill="${MANE}"/>
${eyes(200, 128, 20, 9)}
<ellipse cx="200" cy="150" rx="10" ry="8" fill="#7C2D12"/>
<path d="M186 170 Q200 176 214 170" stroke="#7C2D12" stroke-width="4" fill="none" stroke-linecap="round"/>
<circle cx="174" cy="158" r="8" fill="#FCA5A5" opacity="0.8"/><circle cx="226" cy="158" r="8" fill="#FCA5A5" opacity="0.8"/>`,
  'mascot-celebrate': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#93C5FD"/>
<ellipse cx="200" cy="212" rx="72" ry="58" fill="${LION}"/>
<circle cx="200" cy="132" r="74" fill="${MANE}"/>
<circle cx="200" cy="136" r="52" fill="${LION}"/>
<circle cx="162" cy="94" r="16" fill="${MANE}"/><circle cx="238" cy="94" r="16" fill="${MANE}"/>
<path d="M200 34 L234 92 L166 92 Z" fill="${BLUE}"/><circle cx="200" cy="28" r="10" fill="#F87171"/>
${happyEyes(200, 128, 20)}
<ellipse cx="200" cy="154" rx="12" ry="9" fill="#7C2D12"/>
${confetti(['#2563EB', '#FBBF24', '#F87171', '#93C5FD'])}`,
  'img-elephant': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="140" ry="20" fill="#93C5FD"/>
<ellipse cx="196" cy="204" rx="86" ry="62" fill="#94A3B8"/>
<circle cx="270" cy="164" r="44" fill="#94A3B8"/>
<path d="M244 140 q-30 -6 -34 -34 q28 4 44 22 z" fill="#64748B"/>
<ellipse cx="304" cy="216" rx="26" ry="34" fill="#94A3B8"/>
<path d="M292 240 q14 8 26 -4" stroke="#64748B" stroke-width="6" fill="none" stroke-linecap="round"/>
${eyes(266, 156, 14, 7)}
<rect x="140" y="252" width="24" height="30" rx="10" fill="#64748B"/><rect x="220" y="252" width="24" height="30" rx="10" fill="#64748B"/>
<circle cx="120" cy="120" r="26" fill="#FBBF24"/><path d="M120 108 l5 10 11 1 -8 8 2 11 -10 -5 -10 5 2 -11 -8 -8 11 -1 Z" fill="#fff"/>`,
  'img-fish': `${bg('#BAE6FD', '#7DD3FC')}
<rect x="0" y="0" width="400" height="300" fill="#BAE6FD"/>
${[60, 140, 300, 350].map((x, i) => `<circle cx="${x}" cy="${60 + i * 55}" r="${6 + (i % 3) * 3}" fill="#E0F2FE"/>`).join('')}
<ellipse cx="210" cy="170" rx="84" ry="56" fill="#F97316"/>
<path d="M126 170 L74 132 L74 208 Z" fill="#FB923C"/>
<path d="M210 116 q22 -34 52 -20 q-14 24 -44 34 z" fill="#FB923C"/>
<circle cx="258" cy="158" r="10" fill="#fff"/><circle cx="260" cy="160" r="5" fill="#2B2B3A"/>
<path d="M270 186 q-12 10 -26 4" stroke="#7C2D12" stroke-width="4" fill="none" stroke-linecap="round"/>
<ellipse cx="204" cy="176" rx="34" ry="24" fill="#FDBA74"/>
<ellipse cx="200" cy="286" rx="150" ry="14" fill="#0EA5E9"/>`,
  'img-hen': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="230" rx="66" ry="56" fill="#FDE68A"/>
<circle cx="244" cy="176" r="30" fill="#FDE68A"/>
<path d="M240 148 q8 -18 20 -8 q6 -14 18 -6" stroke="#EF4444" stroke-width="7" fill="none" stroke-linecap="round"/>
<path d="M272 178 l24 8 -24 8 z" fill="#F59E0B"/>
<circle cx="250" cy="172" r="5" fill="#2B2B3A"/>
<path d="M150 214 q-30 -6 -34 -34 q26 6 40 18" fill="#F59E0B"/>
<ellipse cx="196" cy="284" rx="30" ry="8" fill="#F59E0B"/>
<circle cx="190" cy="222" r="10" fill="#fff"/><circle cx="212" cy="234" r="8" fill="#fff"/>
<ellipse cx="320" cy="120" rx="46" ry="34" fill="#fff" stroke="#BFDBFE" stroke-width="5"/>
<ellipse cx="332" cy="106" rx="18" ry="14" fill="#FDE68A"/>`,
  'img-cow': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="140" ry="20" fill="#93C5FD"/>
<ellipse cx="196" cy="210" rx="84" ry="54" fill="#F5F5F4"/>
<ellipse cx="164" cy="200" rx="26" ry="18" fill="#2B2B3A"/><ellipse cx="228" cy="224" rx="20" ry="14" fill="#2B2B3A"/>
<circle cx="272" cy="172" r="38" fill="#F5F5F4"/>
<ellipse cx="294" cy="190" rx="20" ry="15" fill="#F9A8D4"/>
<circle cx="288" cy="188" r="3" fill="#2B2B3A"/><circle cx="300" cy="191" r="3" fill="#2B2B3A"/>
${eyes(268, 162, 13, 6)}
<path d="M248 144 q-8 -18 6 -24 M290 140 q10 -16 22 -8" stroke="#E7E5E4" stroke-width="8" fill="none" stroke-linecap="round"/>
<rect x="146" y="254" width="20" height="30" rx="9" fill="#E7E5E4"/><rect x="234" y="254" width="20" height="30" rx="9" fill="#E7E5E4"/>
<text x="330" y="110" font-family="Arial, sans-serif" font-size="34" font-weight="bold" fill="${BLUE}" text-anchor="middle">?</text>`,
  'img-bigsmall': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="274" rx="160" ry="18" fill="#93C5FD"/>
<ellipse cx="140" cy="216" rx="70" ry="52" fill="#94A3B8"/>
<circle cx="196" cy="182" r="36" fill="#94A3B8"/>
<path d="M176 162 q-24 -4 -28 -26 q22 4 36 18 z" fill="#64748B"/>
<ellipse cx="224" cy="222" rx="20" ry="26" fill="#94A3B8"/>
${eyes(194, 176, 12, 6)}
<rect x="104" y="252" width="20" height="26" rx="9" fill="#64748B"/><rect x="164" y="252" width="20" height="26" rx="9" fill="#64748B"/>
<ellipse cx="310" cy="256" rx="34" ry="22" fill="#D1D5DB"/>
<circle cx="340" cy="242" r="16" fill="#D1D5DB"/>
<circle cx="346" cy="240" r="4" fill="#2B2B3A"/><circle cx="336" cy="240" r="4" fill="#2B2B3A"/>
<path d="M282 250 q-16 -4 -14 -20" stroke="#D1D5DB" stroke-width="6" fill="none" stroke-linecap="round"/>
<path d="M282 140 L282 176 M270 140 h24" stroke="#EF4444" stroke-width="7" stroke-linecap="round"/>
<text x="282" y="132" font-family="Arial, sans-serif" font-size="30" font-weight="bold" fill="#EF4444" text-anchor="middle">VS</text>`,
  'img-forest': `${bg('#DCFCE7', '#86EFAC')}
<rect x="0" y="0" width="400" height="300" fill="#DCFCE7"/>
<rect x="50" y="140" width="26" height="130" rx="8" fill="#92400E"/>
<circle cx="63" cy="110" r="52" fill="#16A34A"/>
<rect x="320" y="150" width="24" height="120" rx="8" fill="#92400E"/>
<circle cx="332" cy="124" r="44" fill="#22C55E"/>
<ellipse cx="200" cy="276" rx="170" ry="18" fill="#86EFAC"/>
<ellipse cx="204" cy="228" rx="64" ry="42" fill="#94A3B8"/>
<circle cx="258" cy="196" r="32" fill="#94A3B8"/>
<path d="M240 176 q-18 -4 -20 -24 q20 4 32 16 z" fill="#64748B"/>
<circle cx="272" cy="190" r="5" fill="#2B2B3A"/>
<ellipse cx="288" cy="204" rx="14" ry="10" fill="#64748B"/>
${eyes(254, 194, 11, 5)}
<path d="M144 216 q-24 -8 -22 -32" stroke="#94A3B8" stroke-width="10" fill="none" stroke-linecap="round"/>
<rect x="170" y="262" width="18" height="24" rx="8" fill="#64748B"/><rect x="226" y="262" width="18" height="24" rx="8" fill="#64748B"/>
<circle cx="120" cy="70" r="22" fill="#FBBF24"/>`,
  'sticker-leaf': `${bg('#DCFCE7', '#BBF7D0')}
${stickerFrame(`<path d="M200 96 q56 -20 64 44 q6 52 -64 68 q-70 -16 -64 -68 q8 -64 64 -44" fill="#22C55E" stroke="#16A34A" stroke-width="6"/>
<path d="M200 112 v84 M200 140 q24 -14 40 -10 M200 164 q-24 -14 -40 -10" stroke="#DCFCE7" stroke-width="6" fill="none" stroke-linecap="round"/>`)}
${confetti(['#16A34A', '#FBBF24'])}`,
  'pro-card': `${bg(SKY, GROUND)}
<rect x="60" y="50" width="280" height="200" rx="24" fill="#fff" stroke="${BLUE}" stroke-width="8"/>
<circle cx="200" cy="120" r="44" fill="${BLUE}"/>
<path d="M180 120 l14 14 28 -32" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round"/>
<rect x="94" y="184" width="212" height="16" rx="8" fill="#BFDBFE"/>
<rect x="114" y="210" width="172" height="16" rx="8" fill="#DBEAFE"/>
${confetti(['#2563EB', '#FBBF24'])}`,
  'diploma-art': `${bg(SKY, '#DBEAFE')}
<rect x="70" y="54" width="260" height="192" rx="18" fill="#fff" stroke="${BLUE}" stroke-width="7"/>
<rect x="88" y="72" width="224" height="156" rx="12" fill="none" stroke="#93C5FD" stroke-width="3"/>
<circle cx="200" cy="130" r="34" fill="#FBBF24"/>
<path d="M200 108 l7 15 17 2 -12 12 3 17 -15 -8 -15 8 3 -17 -12 -12 17 -2 Z" fill="#fff"/>
<rect x="120" y="182" width="160" height="12" rx="6" fill="#BFDBFE"/>
<rect x="146" y="204" width="108" height="12" rx="6" fill="#EFF6FF"/>
${confetti(['#2563EB', '#FBBF24'])}`
};
export default Object.entries(scenes).map(([id, body]) => ({ id, body }));
