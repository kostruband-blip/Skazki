import { eyes, smile, bg, confetti } from './_common.mjs';

const SKY = '#F0FDF4', GROUND = '#BBF7D0', OWL = '#4ADE80', DARK = '#14532D', BEAK = '#F59E0B';
const person = (x, y, shirt, hair) => `
<circle cx="${x}" cy="${y - 46}" r="26" fill="#FDE68A"/>
<path d="M${x - 26} ${y - 56} a26 26 0 0 1 52 0 q-26 -14 -52 0" fill="${hair}"/>
<rect x="${x - 24}" y="${y - 20}" width="48" height="56" rx="16" fill="${shirt}"/>
<circle cx="${x - 9}" cy="${y - 48}" r="4" fill="#2B2B3A"/><circle cx="${x + 9}" cy="${y - 48}" r="4" fill="#2B2B3A"/>
<path d="M${x - 7} ${y - 36} Q${x} ${y - 30} ${x + 7} ${y - 36}" stroke="#2B2B3A" stroke-width="3" fill="none" stroke-linecap="round"/>`;
const owl = `
<ellipse cx="200" cy="270" rx="140" ry="22" fill="#86EFAC"/>
<ellipse cx="200" cy="190" rx="76" ry="84" fill="${OWL}"/>
<ellipse cx="200" cy="212" rx="48" ry="54" fill="#DCFCE7"/>
<path d="M130 170 q-24 40 6 76 q22 -30 18 -70 z" fill="#22C55E"/>
<path d="M270 170 q24 40 -6 76 q-22 -30 -18 -70 z" fill="#22C55E"/>
<circle cx="176" cy="132" r="26" fill="#fff"/><circle cx="224" cy="132" r="26" fill="#fff"/>
<circle cx="176" cy="134" r="11" fill="#2B2B3A"/><circle cx="224" cy="134" r="11" fill="#2B2B3A"/>
<circle cx="180" cy="130" r="4" fill="#fff"/><circle cx="228" cy="130" r="4" fill="#fff"/>
<path d="M200 148 L188 162 L212 162 Z" fill="${BEAK}"/>
<path d="M170 96 L158 74 L184 84 M230 96 L242 74 L216 84" stroke="${DARK}" stroke-width="5" fill="none" stroke-linecap="round"/>
<rect x="176" y="266" width="14" height="14" rx="4" fill="${BEAK}"/><rect x="210" y="266" width="14" height="14" rx="4" fill="${BEAK}"/>`;

const scenes = {
  'hero-mascot': `${bg(SKY, GROUND)}${owl}`,
  'mascot-joy': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="140" ry="22" fill="#86EFAC"/>
<ellipse cx="200" cy="190" rx="76" ry="84" fill="${OWL}"/>
<ellipse cx="200" cy="212" rx="48" ry="54" fill="#DCFCE7"/>
<circle cx="176" cy="132" r="26" fill="#fff"/><circle cx="224" cy="132" r="26" fill="#fff"/>
<path d="M164 134 Q176 122 188 134" stroke="#2B2B3A" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M212 134 Q224 122 236 134" stroke="#2B2B3A" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M200 148 L188 162 L212 162 Z" fill="${BEAK}"/>
<path d="M170 96 L158 74 L184 84 M230 96 L242 74 L216 84" stroke="${DARK}" stroke-width="5" fill="none" stroke-linecap="round"/>
${confetti(['#16A34A', '#F59E0B', '#BBF7D0'])}`,
  'mascot-support': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="270" rx="140" ry="22" fill="#86EFAC"/>
<ellipse cx="200" cy="190" rx="76" ry="84" fill="${OWL}"/>
<ellipse cx="200" cy="212" rx="48" ry="54" fill="#DCFCE7"/>
<circle cx="176" cy="132" r="26" fill="#fff"/><circle cx="224" cy="132" r="26" fill="#fff"/>
${eyes(200, 133, 24, 10)}
<path d="M188 160 Q200 166 212 160" stroke="#2B2B3A" stroke-width="4" fill="none" stroke-linecap="round"/>
<path d="M200 148 L190 160 L210 160 Z" fill="${BEAK}"/>
<path d="M170 96 L158 74 L184 84 M230 96 L242 74 L216 84" stroke="${DARK}" stroke-width="5" fill="none" stroke-linecap="round"/>`,
  'mascot-celebrate': `${bg(SKY, GROUND)}${owl}
<path d="M200 44 L232 96 L168 96 Z" fill="#F59E0B"/><circle cx="200" cy="38" r="10" fill="#EF4444"/>
${confetti(['#16A34A', '#F59E0B', '#EF4444', '#4ADE80'])}`,
  'img-mama': `${bg(SKY, GROUND)}
<rect x="70" y="90" width="120" height="160" rx="16" fill="#fff" stroke="#86EFAC" stroke-width="6"/>
<rect x="88" y="112" width="84" height="60" rx="8" fill="#BFDBFE"/>
${person(250, 230, '#F472B6', '#7C2D12')}
<rect x="236" y="150" width="56" height="40" rx="6" fill="#FDE68A" stroke="#F59E0B" stroke-width="4"/>
<path d="M264 150 v40" stroke="#F59E0B" stroke-width="3"/>`,
  'img-papa': `${bg(SKY, GROUND)}
${person(150, 230, '#60A5FA', '#3F2D1E')}
<rect x="220" y="220" width="40" height="30" rx="6" fill="#F87171"/>
<rect x="226" y="186" width="40" height="30" rx="6" fill="#FBBF24"/>
<rect x="232" y="152" width="40" height="30" rx="6" fill="#34D399"/>
<rect x="238" y="118" width="40" height="30" rx="6" fill="#60A5FA"/>`,
  'img-cat': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="240" rx="110" ry="30" fill="#E5E7EB"/>
<ellipse cx="200" cy="200" rx="70" ry="44" fill="#FB923C"/>
<circle cx="268" cy="176" r="34" fill="#FB923C"/>
<path d="M244 152 L240 128 L264 142 M292 152 L296 128 L272 142" fill="#FB923C"/>
${eyes(268, 174, 12, 6)}${smile(268, 190, 14)}
<path d="M132 204 q-24 -10 -18 -34" stroke="#FB923C" stroke-width="10" fill="none" stroke-linecap="round"/>
<ellipse cx="180" cy="236" rx="16" ry="8" fill="#FDBA74"/><ellipse cx="224" cy="236" rx="16" ry="8" fill="#FDBA74"/>`,
  'img-hen': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="230" rx="66" ry="56" fill="#FDE68A"/>
<circle cx="244" cy="176" r="30" fill="#FDE68A"/>
<path d="M240 148 q8 -18 20 -8 q6 -14 18 -6" stroke="#EF4444" stroke-width="7" fill="none" stroke-linecap="round"/>
<path d="M272 178 l24 8 -24 8 z" fill="#F59E0B"/>
<circle cx="250" cy="172" r="5" fill="#2B2B3A"/>
<path d="M150 214 q-30 -6 -34 -34 q26 6 40 18" fill="#F59E0B"/>
<ellipse cx="196" cy="284" rx="30" ry="8" fill="#F59E0B"/>
<circle cx="190" cy="222" r="10" fill="#fff"/><circle cx="212" cy="234" r="8" fill="#fff"/>`,
  'img-dog': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="238" rx="76" ry="46" fill="#D2A679"/>
<circle cx="272" cy="196" r="36" fill="#D2A679"/>
<path d="M252 172 q-18 -24 -4 -40 q18 10 20 34 z" fill="#8B5E34"/>
${eyes(272, 194, 13, 6)}
<ellipse cx="296" cy="206" rx="14" ry="10" fill="#2B2B3A"/>
<path d="M282 218 q8 8 16 2" stroke="#2B2B3A" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M128 226 q-26 -14 -20 -40" stroke="#D2A679" stroke-width="12" fill="none" stroke-linecap="round"/>
<rect x="160" y="268" width="16" height="16" rx="5" fill="#8B5E34"/><rect x="222" y="268" width="16" height="16" rx="5" fill="#8B5E34"/>`,
  'img-moon': `${bg('#1E3A8A', '#1E3A8A')}
<rect x="0" y="0" width="400" height="300" fill="#1E3A8A"/>
${[[60, 60], [120, 40], [330, 70], [300, 180], [80, 200], [350, 240]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#FDE68A"/>`).join('')}
<rect x="90" y="120" width="220" height="150" rx="14" fill="#FDE68A"/>
<rect x="110" y="140" width="70" height="70" rx="10" fill="#1E3A8A"/>
<rect x="220" y="140" width="70" height="70" rx="10" fill="#1E3A8A"/>
<rect x="176" y="222" width="52" height="48" rx="8" fill="#B45309"/>
<circle cx="300" cy="70" r="44" fill="#FDE68A"/><circle cx="284" cy="60" r="10" fill="#FDE68A" opacity="0.6"/>
<circle cx="316" cy="86" r="7" fill="#FDE68A" opacity="0.6"/>`,
  'img-tree': `${bg(SKY, GROUND)}
<rect x="186" y="150" width="30" height="120" rx="8" fill="#92400E"/>
<circle cx="200" cy="110" r="70" fill="#22C55E"/>
<circle cx="150" cy="140" r="44" fill="#16A34A"/>
<circle cx="252" cy="140" r="44" fill="#16A34A"/>
<circle cx="176" cy="104" r="10" fill="#F87171"/><circle cx="226" cy="126" r="10" fill="#F87171"/><circle cx="206" cy="84" r="10" fill="#F87171"/>
<ellipse cx="200" cy="274" rx="120" ry="18" fill="#86EFAC"/>`,
  'img-apple': `${bg(SKY, GROUND)}
<ellipse cx="200" cy="272" rx="130" ry="20" fill="#BBF7D0"/>
<path d="M200 96 q-70 -24 -84 56 q-12 76 84 116 q96 -40 84 -116 q-14 -80 -84 -56" fill="#EF4444"/>
<path d="M200 96 q-6 -34 24 -48" stroke="#92400E" stroke-width="9" fill="none" stroke-linecap="round"/>
<path d="M210 66 q34 -22 54 4 q-30 22 -54 -4" fill="#22C55E"/>
${eyes(200, 168, 22, 10)}${smile(200, 196, 30)}
<circle cx="164" cy="196" r="10" fill="#FCA5A5" opacity="0.8"/><circle cx="236" cy="196" r="10" fill="#FCA5A5" opacity="0.8"/>`,
  'pro-card': `${bg(SKY, GROUND)}
<rect x="60" y="50" width="280" height="200" rx="24" fill="#fff" stroke="#16A34A" stroke-width="8"/>
<circle cx="200" cy="120" r="44" fill="#16A34A"/>
<path d="M180 120 l14 14 28 -32" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round"/>
<rect x="94" y="184" width="212" height="16" rx="8" fill="#DCFCE7"/>
<rect x="114" y="210" width="172" height="16" rx="8" fill="#BBF7D0"/>
${confetti(['#16A34A', '#F59E0B'])}`,
  'diploma-art': `${bg('#F0FDF4', '#DCFCE7')}
<rect x="70" y="54" width="260" height="192" rx="18" fill="#fff" stroke="#16A34A" stroke-width="7"/>
<rect x="88" y="72" width="224" height="156" rx="12" fill="none" stroke="#86EFAC" stroke-width="3"/>
<circle cx="200" cy="130" r="34" fill="#FBBF24"/>
<path d="M200 108 l7 15 17 2 -12 12 3 17 -15 -8 -15 8 3 -17 -12 -12 17 -2 Z" fill="#fff"/>
<rect x="120" y="182" width="160" height="12" rx="6" fill="#DCFCE7"/>
<rect x="146" y="204" width="108" height="12" rx="6" fill="#ECFDF5"/>
${confetti(['#16A34A', '#F59E0B'])}`
};
export default Object.entries(scenes).map(([id, body]) => ({ id, body }));
