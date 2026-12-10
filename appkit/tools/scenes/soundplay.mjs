import { eyes, smile, happyEyes, bg, confetti } from './_common.mjs';

const SKY = '#FAF5FF', GROUND = '#E9D5FF', FROG = '#4ADE80', DARK = '#14532D', PURPLE = '#9333EA';
const frog = `
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#D8B4FE"/>
<ellipse cx="200" cy="210" rx="84" ry="62" fill="${FROG}"/>
<circle cx="164" cy="132" r="34" fill="${FROG}"/><circle cx="236" cy="132" r="34" fill="${FROG}"/>
<circle cx="164" cy="128" r="20" fill="#fff"/><circle cx="236" cy="128" r="20" fill="#fff"/>
<circle cx="166" cy="130" r="9" fill="#2B2B3A"/><circle cx="238" cy="130" r="9" fill="#2B2B3A"/>
<circle cx="169" cy="126" r="3" fill="#fff"/><circle cx="241" cy="126" r="3" fill="#fff"/>
<path d="M172 178 Q200 200 228 178" stroke="${DARK}" stroke-width="6" fill="none" stroke-linecap="round"/>
<ellipse cx="146" cy="252" rx="26" ry="14" fill="#22C55E"/><ellipse cx="254" cy="252" rx="26" ry="14" fill="#22C55E"/>
<circle cx="172" cy="196" r="9" fill="#F9A8D4" opacity="0.8"/><circle cx="228" cy="196" r="9" fill="#F9A8D4" opacity="0.8"/>`;

const quad = (fill, dark) => `
<ellipse cx="200" cy="270" rx="130" ry="20" fill="${dark}" opacity="0.35"/>
<ellipse cx="200" cy="206" rx="78" ry="50" fill="${fill}"/>
<rect x="150" y="242" width="18" height="34" rx="8" fill="${fill}"/>
<rect x="234" y="242" width="18" height="34" rx="8" fill="${fill}"/>`;

const scenes = {
  'hero-mascot': `${bg(SKY, GROUND)}${frog}`,
  'mascot-joy': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#D8B4FE"/>
<ellipse cx="200" cy="210" rx="84" ry="62" fill="${FROG}"/>
<circle cx="164" cy="132" r="34" fill="${FROG}"/><circle cx="236" cy="132" r="34" fill="${FROG}"/>
<circle cx="164" cy="128" r="20" fill="#fff"/><circle cx="236" cy="128" r="20" fill="#fff"/>
<path d="M154 130 Q164 120 174 130" stroke="#2B2B3A" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M226 130 Q236 120 246 130" stroke="#2B2B3A" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M172 176 Q200 204 228 176 Z" fill="${DARK}"/>
${confetti(['#9333EA', '#4ADE80', '#F9A8D4'])}`,
  'mascot-support': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#D8B4FE"/>
<ellipse cx="200" cy="210" rx="84" ry="62" fill="${FROG}"/>
<circle cx="164" cy="132" r="34" fill="${FROG}"/><circle cx="236" cy="132" r="34" fill="${FROG}"/>
<circle cx="164" cy="128" r="20" fill="#fff"/><circle cx="236" cy="128" r="20" fill="#fff"/>
${eyes(200, 129, 36, 8)}
<path d="M182 182 Q200 190 218 182" stroke="${DARK}" stroke-width="6" fill="none" stroke-linecap="round"/>
<circle cx="172" cy="198" r="9" fill="#F9A8D4" opacity="0.8"/><circle cx="228" cy="198" r="9" fill="#F9A8D4" opacity="0.8"/>`,
  'mascot-celebrate': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="150" ry="22" fill="#D8B4FE"/>
<ellipse cx="200" cy="210" rx="84" ry="62" fill="${FROG}"/>
<circle cx="164" cy="132" r="34" fill="${FROG}"/><circle cx="236" cy="132" r="34" fill="${FROG}"/>
<circle cx="164" cy="128" r="20" fill="#fff"/><circle cx="236" cy="128" r="20" fill="#fff"/>
<circle cx="166" cy="130" r="9" fill="#2B2B3A"/><circle cx="238" cy="130" r="9" fill="#2B2B3A"/>
<path d="M172 178 Q200 202 228 178" stroke="${DARK}" stroke-width="6" fill="none" stroke-linecap="round"/>
<path d="M200 52 L232 104 L168 104 Z" fill="${PURPLE}"/><circle cx="200" cy="46" r="10" fill="#F9A8D4"/>
${confetti(['#9333EA', '#4ADE80', '#FBBF24', '#F9A8D4'])}`,
  'img-cat': `${bg(SKY, GROUND)}${quad('#FB923C', '#FDBA74')}
<circle cx="266" cy="176" r="36" fill="#FB923C"/>
<path d="M242 152 L238 126 L264 142 M290 152 L294 126 L268 142" fill="#FB923C"/>
${eyes(266, 174, 13, 6)}${smile(266, 192, 16)}
<path d="M124 196 q-26 -8 -22 -34" stroke="#FB923C" stroke-width="10" fill="none" stroke-linecap="round"/>
<path d="M188 166 q14 -12 30 -2" stroke="#EA580C" stroke-width="5" fill="none" stroke-linecap="round"/>
<text x="200" y="120" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">М</text>`,
  'img-dog': `${bg(SKY, GROUND)}${quad('#D2A679', '#FDE68A')}
<circle cx="268" cy="178" r="36" fill="#D2A679"/>
<path d="M248 154 q-20 -22 -6 -42 q20 12 22 36 z" fill="#8B5E34"/>
${eyes(268, 176, 13, 6)}
<ellipse cx="294" cy="188" rx="14" ry="10" fill="#2B2B3A"/>
<path d="M276 202 q10 8 18 0" stroke="#2B2B3A" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M124 200 q-28 -12 -22 -38" stroke="#D2A679" stroke-width="12" fill="none" stroke-linecap="round"/>
<text x="196" y="120" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">С</text>`,
  'img-cow': `${bg(SKY, GROUND)}${quad('#F5F5F4', '#E7E5E4')}
<ellipse cx="170" cy="196" rx="26" ry="18" fill="#2B2B3A"/><ellipse cx="230" cy="216" rx="20" ry="14" fill="#2B2B3A"/>
<circle cx="268" cy="176" r="34" fill="#F5F5F4"/>
<ellipse cx="286" cy="192" rx="18" ry="14" fill="#F9A8D4"/>
<circle cx="280" cy="190" r="3" fill="#2B2B3A"/><circle cx="292" cy="192" r="3" fill="#2B2B3A"/>
${eyes(264, 168, 12, 6)}
<path d="M246 150 q-8 -18 6 -24 M286 146 q10 -16 22 -8" stroke="#E7E5E4" stroke-width="8" fill="none" stroke-linecap="round"/>
<text x="190" y="120" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">К</text>`,
  'img-duck': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="130" ry="20" fill="#BAE6FD"/>
<ellipse cx="196" cy="212" rx="76" ry="52" fill="#FDE68A"/>
<circle cx="262" cy="164" r="34" fill="#FDE68A"/>
<path d="M292 162 l30 10 -30 12 z" fill="#F59E0B"/>
<circle cx="268" cy="156" r="5" fill="#2B2B3A"/>
<path d="M132 206 q-28 -4 -34 -28 q26 4 42 14" fill="#FBBF24"/>
<ellipse cx="196" cy="266" rx="40" ry="8" fill="#F59E0B"/>
<text x="190" y="126" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">У</text>`,
  'img-horse': `${bg(SKY, GROUND)}${quad('#D2A679', '#FDE68A')}
<circle cx="270" cy="172" r="34" fill="#D2A679"/>
<path d="M256 146 q-4 -24 14 -30 q4 18 8 28 z" fill="#8B5E34"/>
<ellipse cx="292" cy="186" rx="16" ry="12" fill="#C08552"/>
<circle cx="296" cy="184" r="3" fill="#2B2B3A"/>
${eyes(266, 168, 11, 6)}
<path d="M244 148 q-16 -6 -22 -22" stroke="#8B5E34" stroke-width="8" fill="none" stroke-linecap="round"/>
<path d="M124 198 q-26 -14 -18 -40" stroke="#D2A679" stroke-width="12" fill="none" stroke-linecap="round"/>
<text x="190" y="122" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">Л</text>`,
  'img-rooster': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="130" ry="20" fill="#E9D5FF"/>
<ellipse cx="196" cy="214" rx="72" ry="52" fill="#F87171"/>
<circle cx="258" cy="164" r="32" fill="#F87171"/>
<path d="M244 138 q6 -20 20 -14 q4 -16 18 -10 q8 -12 18 -2" stroke="#EF4444" stroke-width="8" fill="none" stroke-linecap="round"/>
<path d="M288 166 l26 8 -26 10 z" fill="#FBBF24"/>
<circle cx="264" cy="158" r="5" fill="#2B2B3A"/>
<path d="M132 210 q-34 -8 -36 -40 q30 8 48 22" fill="#FDE68A"/>
<path d="M124 234 q-30 6 -46 -8 q26 -14 50 -6" fill="#FBBF24"/>
<ellipse cx="196" cy="266" rx="34" ry="8" fill="#FBBF24"/>
<text x="188" y="128" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">П</text>`,
  'img-sheep': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="130" ry="20" fill="#E9D5FF"/>
<circle cx="176" cy="204" r="40" fill="#fff"/><circle cx="216" cy="196" r="44" fill="#fff"/>
<circle cx="240" cy="220" r="34" fill="#fff"/><circle cx="160" cy="230" r="32" fill="#fff"/>
<circle cx="266" cy="186" r="28" fill="#FDE68A"/>
${eyes(266, 184, 11, 5)}${smile(266, 198, 12)}
<path d="M248 166 q-14 -10 -8 -24" stroke="#FDE68A" stroke-width="7" fill="none" stroke-linecap="round"/>
<rect x="166" y="252" width="14" height="24" rx="6" fill="#FDE68A"/><rect x="220" y="252" width="14" height="24" rx="6" fill="#FDE68A"/>
<text x="188" y="120" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">О</text>`,
  'img-bear': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="130" ry="20" fill="#E9D5FF"/>
<ellipse cx="200" cy="212" rx="80" ry="58" fill="#A16207"/>
<circle cx="200" cy="140" r="52" fill="#A16207"/>
<circle cx="160" cy="104" r="18" fill="#A16207"/><circle cx="240" cy="104" r="18" fill="#A16207"/>
<circle cx="160" cy="104" r="9" fill="#FDE68A"/><circle cx="240" cy="104" r="9" fill="#FDE68A"/>
<ellipse cx="200" cy="156" rx="24" ry="18" fill="#FDE68A"/>
<ellipse cx="200" cy="150" rx="9" ry="7" fill="#2B2B3A"/>
${eyes(200, 134, 20, 8)}
<path d="M186 168 Q200 178 214 168" stroke="#2B2B3A" stroke-width="4" fill="none" stroke-linecap="round"/>
<text x="200" y="88" font-family="Arial, sans-serif" font-size="40" font-weight="bold" fill="${PURPLE}" text-anchor="middle">М</text>`,
  'pro-card': `${bg(SKY, GROUND)}
<rect x="60" y="50" width="280" height="200" rx="24" fill="#fff" stroke="${PURPLE}" stroke-width="8"/>
<circle cx="200" cy="120" r="44" fill="${PURPLE}"/>
<path d="M180 120 l14 14 28 -32" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round"/>
<rect x="94" y="184" width="212" height="16" rx="8" fill="#E9D5FF"/>
<rect x="114" y="210" width="172" height="16" rx="8" fill="#F3E8FF"/>
${confetti(['#9333EA', '#F9A8D4'])}`,
  'diploma-art': `${bg(SKY, '#F3E8FF')}
<rect x="70" y="54" width="260" height="192" rx="18" fill="#fff" stroke="${PURPLE}" stroke-width="7"/>
<rect x="88" y="72" width="224" height="156" rx="12" fill="none" stroke="#D8B4FE" stroke-width="3"/>
<circle cx="200" cy="130" r="34" fill="#FBBF24"/>
<path d="M200 108 l7 15 17 2 -12 12 3 17 -15 -8 -15 8 3 -17 -12 -12 17 -2 Z" fill="#fff"/>
<rect x="120" y="182" width="160" height="12" rx="6" fill="#E9D5FF"/>
<rect x="146" y="204" width="108" height="12" rx="6" fill="#F3E8FF"/>
${confetti(['#9333EA', '#FBBF24'])}`
};
export default Object.entries(scenes).map(([id, body]) => ({ id, body }));
