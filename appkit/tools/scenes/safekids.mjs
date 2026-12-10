import { eyes, smile, happyEyes, bg, confetti, stickerFrame } from './_common.mjs';

const SKY = '#FFEDD5', GROUND = '#FED7AA', CAT = '#FB923C', VEST = '#EA580C', CREAM = '#FFF7ED';

// Котик-маскот SafeKids: жилет дорожной службы
const catBody = `
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#FDBA74"/>
<ellipse cx="200" cy="205" rx="68" ry="62" fill="${CAT}"/>
<path d="M148 185 Q200 168 252 185 L258 240 Q200 258 142 240 Z" fill="${VEST}"/>
<rect x="176" y="176" width="48" height="76" rx="8" fill="#FFF7ED" opacity="0.85"/>
<circle cx="200" cy="118" r="56" fill="${CAT}"/>
<path d="M156 82 L150 44 L186 66 Z" fill="${CAT}"/><path d="M244 82 L250 44 L214 66 Z" fill="${CAT}"/>
<path d="M159 78 L156 56 L176 68 Z" fill="#FFE4C4"/><path d="M241 78 L244 56 L224 68 Z" fill="#FFE4C4"/>
${eyes(200, 112)}
<circle cx="200" cy="130" r="4" fill="#7C2D12"/>
${smile(200, 142, 26)}
<path d="M164 128 L138 122 M164 136 L140 140 M236 128 L262 122 M236 136 L260 140" stroke="#7C2D12" stroke-width="3" stroke-linecap="round"/>
<circle cx="176" cy="138" r="7" fill="#FFC9A3" opacity="0.7"/><circle cx="224" cy="138" r="7" fill="#FFC9A3" opacity="0.7"/>`;

const scenes = {
  'hero-mascot': `${bg(SKY, GROUND)}${catBody}`,
  'mascot-joy': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#FDBA74"/>
<ellipse cx="200" cy="205" rx="68" ry="62" fill="${CAT}"/>
<path d="M148 185 Q200 168 252 185 L258 240 Q200 258 142 240 Z" fill="${VEST}"/>
<circle cx="200" cy="118" r="56" fill="${CAT}"/>
<path d="M156 82 L150 44 L186 66 Z" fill="${CAT}"/><path d="M244 82 L250 44 L214 66 Z" fill="${CAT}"/>
${happyEyes(200, 110)}
<path d="M182 136 Q200 156 218 136 Z" fill="#7C2D12"/>
<circle cx="176" cy="140" r="8" fill="#FFC9A3" opacity="0.8"/><circle cx="224" cy="140" r="8" fill="#FFC9A3" opacity="0.8"/>
<path d="M150 60 Q140 30 165 40" stroke="#EA580C" stroke-width="6" fill="none" stroke-linecap="round"/>
${confetti(['#EA580C', '#FDBA74', '#16A34A'])}`,
  'mascot-support': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#FDBA74"/>
<ellipse cx="200" cy="205" rx="68" ry="62" fill="${CAT}"/>
<path d="M148 185 Q200 168 252 185 L258 240 Q200 258 142 240 Z" fill="${VEST}"/>
<circle cx="200" cy="118" r="56" fill="${CAT}"/>
<path d="M156 82 L150 44 L186 66 Z" fill="${CAT}"/><path d="M244 82 L250 44 L214 66 Z" fill="${CAT}"/>
${eyes(200, 112)}
<path d="M186 144 Q200 150 214 144" stroke="#2B2B3A" stroke-width="4" fill="none" stroke-linecap="round"/>
<path d="M184 96 Q192 92 200 96 M200 96 Q208 92 216 96" stroke="#7C2D12" stroke-width="3" fill="none" stroke-linecap="round"/>
<circle cx="176" cy="138" r="7" fill="#FFC9A3" opacity="0.7"/><circle cx="224" cy="138" r="7" fill="#FFC9A3" opacity="0.7"/>`,
  'mascot-celebrate': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#FDBA74"/>
<ellipse cx="200" cy="205" rx="68" ry="62" fill="${CAT}"/>
<path d="M148 185 Q200 168 252 185 L258 240 Q200 258 142 240 Z" fill="${VEST}"/>
<circle cx="200" cy="118" r="56" fill="${CAT}"/>
<path d="M156 82 L150 44 L186 66 Z" fill="${CAT}"/><path d="M244 82 L250 44 L214 66 Z" fill="${CAT}"/>
<path d="M200 30 L232 86 L168 86 Z" fill="#16A34A"/><circle cx="200" cy="26" r="10" fill="#EA580C"/>
${happyEyes(200, 116)}
<path d="M180 140 Q200 162 220 140 Z" fill="#7C2D12"/>
${confetti(['#EA580C', '#16A34A', '#9333EA', '#FDBA74'])}
<path d="M60 90 l14 14 M340 90 l-14 14 M70 200 l14 -14 M330 200 l-14 -14" stroke="#EA580C" stroke-width="5" stroke-linecap="round"/>`,
  'step-road': `${bg(SKY, GROUND)}
<rect x="0" y="170" width="400" height="130" fill="#6B7280"/>
<rect x="0" y="164" width="400" height="10" fill="#FBBF24"/>
${[20, 90, 160, 230, 300, 370].map((x) => `<rect x="${x}" y="230" width="44" height="10" rx="5" fill="#FFF7ED"/>`).join('')}
<rect x="60" y="70" width="16" height="100" rx="6" fill="#374151"/>
<rect x="44" y="40" width="48" height="76" rx="12" fill="#1F2937"/>
<circle cx="68" cy="60" r="10" fill="#EF4444"/><circle cx="68" cy="82" r="10" fill="#FBBF24"/><circle cx="68" cy="104" r="10" fill="#22C55E"/>
<ellipse cx="300" cy="252" rx="46" ry="14" fill="#4B5563"/>
<rect x="262" y="214" width="76" height="34" rx="12" fill="#3B82F6"/>
<circle cx="280" cy="252" r="12" fill="#1F2937"/><circle cx="322" cy="252" r="12" fill="#1F2937"/>
<circle cx="300" cy="130" r="40" fill="#FBBF24"/><path d="M282 130 l12 12 22 -24" stroke="#1F2937" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  'step-stranger': `${bg(SKY, GROUND)}
<rect x="30" y="90" width="140" height="160" rx="14" fill="#FDE68A"/><rect x="52" y="120" width="44" height="44" rx="8" fill="#93C5FD"/>
<rect x="110" y="176" width="44" height="74" rx="8" fill="#B45309"/>
<circle cx="285" cy="120" r="44" fill="#F9A8D4"/><path d="M255 160 Q285 148 315 160 L322 240 Q285 254 248 240 Z" fill="#EC4899"/>
${eyes(285, 116, 14, 7)}${smile(285, 136, 18)}
<path d="M248 176 L214 150" stroke="#EC4899" stroke-width="12" stroke-linecap="round"/>
<circle cx="200" cy="150" r="30" fill="#FBBF24"/>
<path d="M172 176 Q200 166 228 176 L232 236 Q200 246 168 236 Z" fill="#22C55E"/>
${eyes(200, 148, 11, 6)}${smile(200, 162, 14)}
<circle cx="150" cy="96" r="26" fill="#EF4444"/><path d="M150 70 L150 56" stroke="#16A34A" stroke-width="6" stroke-linecap="round"/>
<circle cx="150" cy="96" r="12" fill="#FFF7ED"/>`,
  'step-home': `${bg(SKY, GROUND)}
<path d="M70 150 L200 60 L330 150 L330 260 L70 260 Z" fill="#FCA5A5"/>
<path d="M50 156 L200 50 L350 156 L336 176 L200 76 L64 176 Z" fill="#DC2626"/>
<rect x="160" y="180" width="64" height="80" rx="8" fill="#7C3AED"/><circle cx="214" cy="222" r="5" fill="#FBBF24"/>
<rect x="94" y="176" width="52" height="52" rx="8" fill="#BFDBFE" stroke="#FFF7ED" stroke-width="6"/>
<rect x="254" y="176" width="52" height="52" rx="8" fill="#BFDBFE" stroke="#FFF7ED" stroke-width="6"/>
<rect x="176" y="106" width="48" height="30" rx="6" fill="#FDE68A"/>
<circle cx="200" cy="140" r="0" fill="none"/>
<circle cx="330" cy="80" r="34" fill="#FBBF24"/><circle cx="360" cy="70" r="26" fill="#FBBF24"/>
<path d="M120 260 Q120 226 152 226 Q158 206 180 210" stroke="#16A34A" stroke-width="8" fill="none" stroke-linecap="round"/>`,
  'step-store': `${bg(SKY, GROUND)}
<rect x="60" y="70" width="280" height="150" rx="16" fill="#FDE68A"/>
<path d="M50 70 L350 70 L336 120 L64 120 Z" fill="#EF4444"/>
${[80, 140, 200, 260, 320].map((x) => `<rect x="${x - 24}" y="70" width="48" height="50" fill="#FFF7ED" opacity="0.9"/>`).join('')}
<rect x="90" y="140" width="90" height="80" rx="10" fill="#93C5FD"/>
<rect x="220" y="140" width="90" height="80" rx="10" fill="#86EFAC"/>
<rect x="170" y="150" width="60" height="70" rx="8" fill="#B45309"/>
<circle cx="200" cy="256" r="26" fill="#FBBF24"/>
<path d="M176 282 Q200 272 224 282 L226 300 L174 300 Z" fill="#EC4899"/>
${eyes(200, 252, 10, 5)}${smile(200, 264, 12)}
<rect x="240" y="230" width="14" height="60" rx="6" fill="#374151"/>
<circle cx="247" cy="222" r="16" fill="#16A34A"/>
<path d="M240 222 l6 6 12 -14" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  'step-water': `${bg('#BAE6FD', '#7DD3FC')}
<rect x="0" y="180" width="400" height="120" fill="#0EA5E9"/>
<path d="M0 180 Q50 168 100 180 T200 180 T300 180 T400 180 L400 200 L0 200 Z" fill="#38BDF8"/>
${[40, 130, 250, 340].map((x) => `<path d="M${x} 230 q14 -10 28 0" stroke="#BAE6FD" stroke-width="5" fill="none" stroke-linecap="round"/>`).join('')}
<ellipse cx="200" cy="270" rx="120" ry="26" fill="#FDE68A"/>
<circle cx="200" cy="90" r="40" fill="#FBBF24"/>
<path d="M176 62 Q200 40 224 62" stroke="#DC2626" stroke-width="10" fill="none" stroke-linecap="round"/>
${eyes(200, 88, 14, 7)}${smile(200, 106, 18)}
<path d="M300 120 a26 26 0 1 1 0 52 a26 26 0 1 1 0 -52" fill="#38BDF8" opacity="0.6"/>
<circle cx="308" cy="136" r="5" fill="#fff"/><circle cx="296" cy="152" r="4" fill="#fff"/>`,
  'step-emergency': `${bg(SKY, GROUND)}
<rect x="60" y="60" width="280" height="180" rx="20" fill="#FFF7ED" stroke="#EA580C" stroke-width="8"/>
<rect x="84" y="84" width="232" height="56" rx="12" fill="#1F2937"/>
<text x="200" y="126" font-family="Arial, sans-serif" font-size="44" font-weight="bold" fill="#fff" text-anchor="middle">112</text>
<circle cx="130" cy="196" r="26" fill="#EF4444"/><rect x="122" y="174" width="16" height="44" rx="4" fill="#fff"/>
<rect x="110" y="186" width="40" height="16" rx="4" fill="#fff"/>
<rect x="180" y="170" width="140" height="52" rx="12" fill="#FED7AA"/>
<rect x="194" y="184" width="70" height="10" rx="5" fill="#B45309"/><rect x="194" y="200" width="100" height="10" rx="5" fill="#D97706"/>
<circle cx="330" cy="250" r="30" fill="#22C55E"/><path d="M318 250 l8 8 16 -18" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  'sticker-star': `${bg('#FEF3C7', '#FDE68A')}
${stickerFrame(`<path d="M200 78 L222 128 L276 132 L236 168 L248 222 L200 194 L152 222 L164 168 L124 132 L178 128 Z" fill="#FBBF24" stroke="#B45309" stroke-width="6"/>
${eyes(200, 148, 14, 7)}${smile(200, 168, 20)}`)}
${confetti(['#EA580C', '#F59E0B', '#16A34A'])}`,
  'sticker-shield': `${bg('#DBEAFE', '#BFDBFE')}
${stickerFrame(`<path d="M200 74 L266 100 L266 158 Q266 210 200 236 Q134 210 134 158 L134 100 Z" fill="#3B82F6" stroke="#1D4ED8" stroke-width="6"/>
<path d="M176 154 l18 18 34 -40" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round"/>`)}
${confetti(['#3B82F6', '#93C5EA', '#FBBF24'])}`,
  'pro-card': `${bg('#FFEDD5', '#FED7AA')}
<rect x="60" y="50" width="280" height="200" rx="24" fill="#FFF7ED" stroke="#EA580C" stroke-width="8"/>
<circle cx="200" cy="120" r="44" fill="#EA580C"/>
<path d="M200 88 l10 22 24 3 -17 17 4 24 -21 -11 -21 11 4 -24 -17 -17 24 -3 Z" fill="#FFF7ED"/>
<rect x="94" y="184" width="212" height="16" rx="8" fill="#FED7AA"/>
<rect x="114" y="210" width="172" height="16" rx="8" fill="#FDE68A"/>
${confetti(['#EA580C', '#FDBA74'])}`,
  'diploma-art': `${bg('#FEF9C3', '#FEF3C7')}
<rect x="70" y="54" width="260" height="192" rx="18" fill="#FFFBEB" stroke="#CA8A04" stroke-width="7"/>
<rect x="88" y="72" width="224" height="156" rx="12" fill="none" stroke="#FBBF24" stroke-width="3"/>
<circle cx="200" cy="130" r="34" fill="#FBBF24"/>
<path d="M200 108 l7 15 17 2 -12 12 3 17 -15 -8 -15 8 3 -17 -12 -12 17 -2 Z" fill="#FFFBEB"/>
<rect x="120" y="182" width="160" height="12" rx="6" fill="#FDE68A"/>
<rect x="146" y="204" width="108" height="12" rx="6" fill="#FEF3C7"/>
${confetti(['#CA8A04', '#F59E0B', '#16A34A'])}`
};

export default Object.entries(scenes).map(([id, body]) => ({ id, body }));
