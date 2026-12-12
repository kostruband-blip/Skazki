// Строгая валидация контента, придуманного Gemini: схема, длины, запрещённые слова,
// никаких телефонов, адресов, ссылок и доменов .ru/.by.
const ENGINES = ['missions', 'reader', 'trainer', 'quiz'];

const PHONE = /\+\d[\d\s()\-]{7,}|\b\d{6,}\b/;
const LINK = /https?:\/\/(?!www\.w3\.org)|www\.[a-z]/i;
const DOMAIN = /\b[a-z0-9-]+\.(?:ru|by|su|рф)\b/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const ADDRESS = /\b(?:ул\.|улица|проспект|вул\.|вулиця|д\. \d)/i;
const AI_WORDS = /(?<![а-яёіїєґ])ИИ(?![а-яёіїєґ])|нейросет|\bAI\b/i;
const SCARY = /кошмар|жесток|кровь|смерт|убий|нож(?!к)|пистолет|оружи|пугающ|ужас|страшил|злодей держит/i;
const MEDICAL = /лечит|вылеч|гарантирует сон|заменяет врача|диагноз/i;

export function forbidden(text) {
  const hits = [];
  let m;
  // hex-цвета (#432818) — не текст: вырезаем, чтобы PHONE не считал их телефоном
  const t = String(text).replace(/#[0-9A-Fa-f]{3,8}\b/g, ' ');
  if ((m = PHONE.exec(t))) hits.push(`телефон/длинное число: «${m[0]}»`);
  if ((m = LINK.exec(t))) hits.push(`ссылка: «${m[0]}»`);
  if ((m = DOMAIN.exec(t))) hits.push(`домен .ru/.by: «${m[0]}»`);
  if ((m = EMAIL.exec(t))) hits.push(`email: «${m[0]}»`);
  if ((m = ADDRESS.exec(t))) hits.push(`адрес: «${m[0]}»`);
  if ((m = AI_WORDS.exec(t))) hits.push(`упоминание ИИ/AI: «${m[0]}»`);
  if ((m = SCARY.exec(t))) hits.push(`пугающий контент: «${m[0]}»`);
  if ((m = MEDICAL.exec(t))) hits.push(`медицинское обещание: «${m[0]}»`);
  return hits;
}

const rec3 = (v) => v && typeof v === 'object' && ['ru', 'uk', 'en'].every((l) => typeof v[l] === 'string' && v[l].trim());
const str3 = (v, max) => rec3(v) && Object.values(v).every((s) => s.length <= max);

export function validateContent(app) {
  const errors = [];
  const bad = (path, msg) => errors.push(`${path}: ${msg}`);
  if (!ENGINES.includes(app.engine)) bad('engine', `неизвестный движок ${app.engine}`);
  if (!/^[a-z][a-z0-9-]{2,28}$/.test(app.slug || '')) bad('slug', 'некорректный слаг');
  if (!/^\d+-\d+$/.test(app.age || '')) bad('age', 'некорректный возраст');
  if (!str3(app.title, 60)) bad('title', 'нужны ru/uk/en ≤60 символов');
  if (!str3(app.tagline, 120)) bad('tagline', 'нужны ru/uk/en ≤120 символов');
  if (!app.palette || !/^#[0-9A-Fa-f]{6}$/.test(app.palette.primary || '')) bad('palette.primary', 'нужен HEX');
  if (!app.freeLevels || app.freeLevels < 3 || app.freeLevels > 5) bad('freeLevels', 'должно быть 3–5');

  const checkRec = (v, path, max) => { if (!str3(v, max)) bad(path, `нужны ru/uk/en ≤${max}`); };
  if (app.engine === 'missions') {
    if (!Array.isArray(app.steps) || app.steps.length < 6 || app.steps.length > 8) bad('steps', 'нужно 6–8 шагов');
    (app.steps || []).forEach((s, i) => {
      checkRec(s.title, `steps[${i}].title`, 60);
      checkRec(s.text, `steps[${i}].text`, 300);
    });
  } else if (app.engine === 'reader') {
    if (!Array.isArray(app.items) || app.items.length < 6 || app.items.length > 10) bad('items', 'нужно 6–10 слов');
    (app.items || []).forEach((it, i) => {
      checkRec(it.word, `items[${i}].word`, 30);
      checkRec(it.text, `items[${i}].text`, 120);
      for (const l of ['ru', 'uk', 'en']) {
        if (!Array.isArray(it.syllables?.[l]) || !it.syllables[l].length || it.syllables[l].some((x) => typeof x !== 'string' || !x)) {
          bad(`items[${i}].syllables.${l}`, 'нужен непустой массив слогов');
        }
      }
    });
  } else if (app.engine === 'trainer') {
    if (!Array.isArray(app.cards) || app.cards.length < 6 || app.cards.length > 10) bad('cards', 'нужно 6–10 карточек');
    (app.cards || []).forEach((c, i) => {
      const letterOk = (v) => typeof v === 'string' && v.trim() && v.length <= 2;
      const lt = c.letter;
      if (!(letterOk(lt) || (lt && typeof lt === 'object' && ['ru', 'uk', 'en'].every((l) => letterOk(lt[l]))))) bad(`cards[${i}].letter`, 'одна буква (строка или {ru,uk,en})');
      checkRec(c.prompt, `cards[${i}].prompt`, 80);
      checkRec(c.sound, `cards[${i}].sound`, 30);
    });
  } else if (app.engine === 'quiz') {
    if (!Array.isArray(app.questions) || app.questions.length < 6 || app.questions.length > 8) bad('questions', 'нужно 6–8 вопросов');
    (app.questions || []).forEach((q, i) => {
      checkRec(q.q, `questions[${i}].q`, 120);
      for (const l of ['ru', 'uk', 'en']) {
        const o = q.options?.[l];
        if (!Array.isArray(o) || o.length !== 3 || o.some((x) => typeof x !== 'string' || !x.trim() || x.length > 40)) {
          bad(`questions[${i}].options.${l}`, 'ровно 3 варианта ≤40 символов');
        }
      }
      if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 2) bad(`questions[${i}].correct`, '0–2');
    });
  }

  if (!app.pro || !str3(app.pro.title, 60) || !str3(app.pro.text, 220)) bad('pro', 'нужны title/text ru/uk/en');
  if (!Array.isArray(app.pro?.benefits) || app.pro.benefits.length !== 3 || app.pro.benefits.some((b) => !str3(b, 80))) {
    bad('pro.benefits', 'нужно 3 преимущества ru/uk/en');
  }
  if (!app.diploma || !str3(app.diploma.title, 80) || !str3(app.diploma.text, 200)) bad('diploma', 'нужны title/text ru/uk/en');

  // проверка запрещённого по всем строковым значениям
  const walk = (node, path) => {
    if (typeof node === 'string') {
      const hits = forbidden(node);
      if (hits.length) bad(path, `запрещено: ${hits.join(', ')}`);
    } else if (Array.isArray(node)) node.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (node && typeof node === 'object') Object.entries(node).forEach(([k, v]) => walk(v, path ? `${path}.${k}` : k));
  };
  walk(app, '');
  return errors;
}

const PRIM = /<(path|circle|rect|ellipse|polygon|polyline|line)\b/g;

export function validateSvg(svg) {
  const errors = [];
  if (typeof svg !== 'string' || !svg.includes('<svg')) return ['в ответе нет <svg>'];
  if (!/viewBox\s*=/.test(svg)) errors.push('нет viewBox');
  if (/<script/i.test(svg)) errors.push('внедрён <script>');
  if (svg.length > 25600) errors.push(`слишком большой: ${svg.length} байт`);
  if (svg.length < 500) errors.push(`слишком маленький: ${svg.length} байт`);
  const prims = (svg.match(PRIM) || []).length;
  if (prims < 3) errors.push(`примитивов ${prims} < 3`);
  if (forbidden(svg.replace(/<[^>]+>/g, ' ')).length) errors.push('запрещённый текст внутри SVG');
  const stack = [];
  for (const tag of svg.match(/<\/?[a-zA-Z][^>]*>/g) || []) {
    const m = tag.match(/^<(\/)?([a-zA-Z][\w:-]*)/);
    if (!m) continue;
    if (m[1]) { if (stack.pop() !== m[2]) { errors.push('XML не сбалансирован'); break; } }
    else if (!tag.endsWith('/>')) stack.push(m[2]);
  }
  if (!errors.length && stack.length) errors.push('XML не сбалансирован (незакрытые теги)');
  return errors;
}

export function translit(s) {
  const map = {
    а:'a',б:'b',в:'v',г:'h',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',
    р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya',
    і:'i',ї:'yi',є:'ye',ґ:'g'
  };
  return s.toLowerCase().split('').map((c) => (c in map ? map[c] : /[a-z0-9]/.test(c) ? c : '-'))
    .join('').replace(/-+/g, '-').replace(/^-|-$/g, '');
}
