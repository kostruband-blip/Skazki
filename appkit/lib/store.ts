'use client';
export function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem('ak:' + key); return raw ? (JSON.parse(raw) as T) : fallback; }
  catch { return fallback; }
}
export function save(key: string, value: unknown): void {
  try { localStorage.setItem('ak:' + key, JSON.stringify(value)); } catch { /* private mode */ }
}
// Нет голоса нужного языка — читаем слоги ФОНЕТИКОЙ («ва», «тэр»),
// а не по буквам («дабл-ю эй»): это чтение по слогам, а не по буквам.
const EN_PHONETIC: Array<[string, string]> = [
  ['tion', 'шн'], ['ough', 'аф'], ['sh', 'ш'], ['ch', 'ч'], ['th', 'с'], ['ph', 'ф'], ['ng', 'нг'], ['qu', 'кв'],
  ['ee', 'и'], ['oo', 'у'], ['ai', 'эй'], ['ay', 'эй'], ['ow', 'оу'], ['ou', 'ау'], ['oa', 'оу'], ['ea', 'и'],
  ['er', 'ер'], ['ar', 'ар'], ['or', 'ор'], ['ir', 'ир'], ['ur', 'ур'],
  ['a', 'а'], ['b', 'б'], ['c', 'к'], ['d', 'д'], ['e', 'э'], ['f', 'ф'], ['g', 'г'], ['h', 'х'], ['i', 'и'],
  ['j', 'дж'], ['k', 'к'], ['l', 'л'], ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'], ['r', 'р'], ['s', 'с'],
  ['t', 'т'], ['u', 'у'], ['v', 'в'], ['w', 'в'], ['x', 'кс'], ['y', 'и'], ['z', 'з'],
];

function enToPhoneticRu(text: string): string {
  let out = '';
  let rest = text.toLowerCase();
  while (rest.length > 0) {
    const hit = EN_PHONETIC.find(([from]) => rest.startsWith(from));
    if (hit) { out += hit[1]; rest = rest.slice(hit[0].length); }
    else { out += rest.charAt(0); rest = rest.slice(1); }
  }
  return out;
}

// Озвучка слога: короткий открытый слог (ri, wa, ny) движок может прочитать
// ПО БУКВАМ («R-I»). Даём «говорящее» написание: ri → rih, wa → wah, ny → nee —
// движок произносит СЛОГ целиком, а не алфавит. Буквы (одиночные) и фразы не трогаем.
function enSpeechForm(text: string): string {
  if (!/^[a-z]{2,3}$/i.test(text) || !/[aeiouy]$/i.test(text)) return text;
  return text.toLowerCase().endsWith('y') ? text.slice(0, -1) + 'ee' : text + 'h';
}

export function speak(text: string, lang: string): void {
  try {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const tag = lang === 'uk' ? 'uk-UA' : lang === 'en' ? 'en-US' : 'ru-RU';
    const norm = (s: string) => s.replace('_', '-').toLowerCase();
    const pickVoice = () => {
      const voices = synth.getVoices();
      return voices.find((v) => norm(v.lang) === norm(tag))
        || voices.find((v) => norm(v.lang).startsWith(tag.slice(0, 2)))
        || null;
    };
    const run = () => {
      // Голос выбираем ПОСЛЕДНЕЙ свежей выборкой и ставим ДО speak: иначе
      // Chrome берёт системный голос по умолчанию.
      const voice = pickVoice();
      const allVoices = synth.getVoices();
      const ruVoice = allVoices.find((v) => norm(v.lang).startsWith('ru'))
        || allVoices.find((v) => norm(v.lang).startsWith('uk'))
        || null;
      let spoken = text;
      let spokenTag = tag;
      let useVoice: SpeechSynthesisVoice | null = voice;
      if (tag === 'en-US') {
        const short = /^[a-z]{2,4}$/i.test(text);
        if (!voice || (short && ruVoice)) {
          // Короткий слог движок может прочитать ПО БУКВАМ («R-I»). Читаем
          // кириллической фонетикой русским голосом: «ри», «ва» — это звук
          // СЛОГА целиком, побуквенное чтение невозможно.
          spoken = enToPhoneticRu(text);
          spokenTag = 'ru-RU';
          useVoice = ruVoice;
        } else {
          // Длинные слова движок произносит целиком; на всякий случай —
          // «говорящее» написание коротких слогов (ri → rih, wa → wah).
          spoken = enSpeechForm(text);
        }
      }
      const u = new SpeechSynthesisUtterance(spoken);
      u.lang = spokenTag;
      u.rate = lang === 'en' ? 0.65 : 0.8;
      u.pitch = 1.1;
      if (useVoice) u.voice = useVoice;
      synth.speak(u);
    };
    const start = () => {
      if (synth.speaking || synth.pending) {
        // После cancel() Chrome может уронить фразу системному голосу — даём паузу.
        synth.cancel();
        window.setTimeout(run, 80);
      } else {
        run();
      }
    };
    if (synth.getVoices().length) {
      start();
    } else {
      // Chrome: список голосов грузится асинхронно — ждём и выбираем явно.
      let tries = 0;
      const poll = window.setInterval(() => {
        tries += 1;
        if (synth.getVoices().length || tries > 25) {
          window.clearInterval(poll);
          start();
        }
      }, 100);
    }
  } catch { /* no voice */ }
}
