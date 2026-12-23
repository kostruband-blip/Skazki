// lib/demo.ts — сказка, когда ИИ-генерация недоступна (ключ OpenAI не подключён).
//
// Раньше здесь была ОДНА универсальная история на все случаи: она не учитывала ни
// выбранную тему, ни друга, ни возраст, и интерфейс честно предупреждал, что это
// «готовая универсальная история». Теперь сказка собирается из наших собственных
// готовых фрагментов ПО ПАРАМЕТРАМ семьи: имя, герой (с родом), сказочный друг,
// любимая игрушка, тема разговора, возраст (длина и сложность фраз), продолжение
// вчерашней истории и язык (ru/uk/en).
//
// Это НЕ имитация ИИ: внешних вызовов нет, ничего не отправляется наружу, тексты —
// наши. В интерфейсе так и написано: «сказка собрана из готовых фрагментов».
//
// Ограничение F-27: app/api/generate-story/route.ts менять нельзя, поэтому сюда не
// передаются выбранный мир приключения и желаемая длина — они начнут работать, когда
// будет подключён OpenAI (в промпт они уже уходят). Всё остальное используется здесь.
import type { Language } from './i18n';
import type { Age, FriendId, HeroId, Profile, Topic } from './types';

// Слова героя для демо-текста (род для глагола в русском: жил/жила).
const HERO_WORDS: Record<HeroId, { ru: string; uk: string; en: string; fem?: boolean }> = {
  boy: { ru: 'мальчик', uk: 'хлопчик', en: 'boy' },
  girl: { ru: 'девочка', uk: 'дівчинка', en: 'girl', fem: true },
  fox: { ru: 'лисёнок', uk: 'лисеня', en: 'little fox' },
  bear: { ru: 'медвежонок', uk: 'ведмедик', en: 'little bear cub' },
  bunny: { ru: 'зайчик', uk: 'зайчик', en: 'little bunny' },
  owl: { ru: 'сова', uk: 'сова', en: 'little owl', fem: true },
};

// Сказочный друг из каталога + его короткая черта (характеры — lib/canon.ts).
const FRIEND_WORDS: Record<FriendId, { ru: string; uk: string; en: string; fem?: boolean }> = {
  star: { ru: 'Звёздочка', uk: 'Зірочка', en: 'the little star', fem: true },
  fox: { ru: 'лисёнок', uk: 'лисеня', en: 'the little fox' },
  owl: { ru: 'совушка', uk: 'совушка', en: 'the little owl', fem: true },
  dolphin: { ru: 'дельфинёнок', uk: 'дельфинятко', en: 'the little dolphin' },
  turtle: { ru: 'черепашка', uk: 'черепашка', en: 'the little turtle', fem: true },
  squirrel: { ru: 'белочка', uk: 'білочка', en: 'the little squirrel', fem: true },
};
const FRIEND_TRAIT: Record<FriendId, { ru: string; uk: string; en: string }> = {
  star: { ru: 'умеет светить так мягко, что темнота становится доброй', uk: 'уміє світити так лагідно, що темрява стає доброю', en: 'can glow so softly that the dark turns kind' },
  fox: { ru: 'всегда возвращается за друзьями, если кто-то отстал', uk: 'завжди вертається по друзів, якщо хтось відстав', en: 'always goes back for a friend who has fallen behind' },
  owl: { ru: 'знает много тихих историй и никогда не торопит', uk: 'знає багато тихих історій і ніколи не квапить', en: 'knows many quiet stories and never hurries anyone' },
  dolphin: { ru: 'умеет рассмешить так, что печаль становится меньше', uk: 'уміє розсмішити так, що смуток стає меншим', en: 'can make you laugh until a worry feels smaller' },
  turtle: { ru: 'никогда не спешит и потому всегда всё успевает', uk: 'ніколи не поспішає і тому завжди все встигає', en: 'never rushes, and so always has time for everything' },
  squirrel: { ru: 'всегда делится запасами и заботится о друзьях', uk: 'завжди ділиться запасами і дбає про друзів', en: 'always shares her stores and looks after her friends' },
};

// Тематические сцены: ситуация и доброе решение по каждой теме каталога.
type Scene = { title: string; situation: string; kind: string };
const SCENES: Record<Topic, Record<Language, Scene>> = {
  dark: {
    ru: { title: 'карманный рассвет', situation: 'За окном было темно, и тени казались незнакомыми. Тогда на подоконник тихонько лёг лунный свет, и комната снова ста́ла уютной.', kind: 'Друзья придумали карманный рассвет: маленький тёплый огонёк, который всегда можно носить с собой. Ста́ло спокойнее, потому что темнота — это просто время, когда ночь бережёт дом.' },
    uk: { title: 'кишеньковий світанок', situation: 'За вікном було темно, і тіні здавалися незнайомими. Тоді на підвіконня тихенько ліг місячний промінь, і кімната знову стала затишною.', kind: 'Друзі вигадали кишеньковий світанок: маленький теплий вогник, який завжди можна носити з собою. Стало спокійніше, бо темрява — це просто час, коли ніч береже дім.' },
    en: { title: 'the pocket sunrise', situation: 'Outside the window it was dark, and the shadows looked unfamiliar. Then moonlight settled softly on the windowsill, and the room felt cosy again.', kind: 'The friends invented a pocket sunrise: a small warm light you can always carry with you. It felt calmer, because the dark is simply the time when the night takes care of the house.' },
  },
  habits: {
    ru: { title: 'звёздная щётка', situation: 'На полке ждала мягкая щётка, а игрушкам хотелось вернуться в свои уютные домики. Всё это можно сделать не торопясь, шаг за шагом.', kind: 'Други придумали игру: каждая чистая зуботка — это маленькая звёздочка, а каждая игрушка на своём месте — уютный домик. Дела пошли весело, и вечер стал спокойнее.' },
    uk: { title: 'зоряна щіточка', situation: 'На полиці чекала м’яка щіточка, а іграшкам хотілося повернутися у свої затишні домівки. Усе це можна зробити не поспіхом, крок за кроком.', kind: 'Друзі вигадали гру: кожен чистий зубик — це маленька зірочка, а кожна іграшка на своєму місці — затишна домівка. Справи пішли весело, і вечір став спокійнішим.' },
    en: { title: 'the starry toothbrush', situation: 'On the shelf a soft toothbrush was waiting, and the toys wanted to go back to their cosy homes. All of it could be done without hurrying, one small step at a time.', kind: 'The friends made a game of it: every clean tooth is a little star, and every toy in its place is a cosy house. Things went cheerfully, and the evening grew calmer.' },
  },
  sleep: {
    ru: { title: 'сонная звёздочка', situation: 'Даже после весёлого дня бывает трудно остановиться: столько всего хочется успеть! Но вечер уже приготовил для отдыха мягкую подушку.', kind: 'Други устроили сонную зарядку: медленно потянуться, зевнуть, как львёнок, и послушать, как дышит дом. Тело само подсказало, что пора отдыхать.' },
    uk: { title: 'сонна зірочка', situation: 'Навіть після веселого дня буває важко зупинитися: стільки всього хочеться встигнути! Та вечір уже приготував для відпочинку м’яку подушку.', kind: 'Друзі влаштували сонну розминку: повільно потягнутися, позіхнути, наче левеня, і послухати, як дихає дім. Тіло саме підказало, що пора відпочивати.' },
    en: { title: 'the sleepy little star', situation: 'Even after a happy day it can be hard to stop: there is so much you still want to do! But the evening had already got a soft pillow ready.', kind: 'The friends did a sleepy stretch: reach slowly, yawn like a little lion, and listen to the house breathing. The body itself said it was time to rest.' },
  },
  kindergarten: {
    ru: { title: 'новый день', situation: 'Впереди был новый день в садике. Незнакомые комнаты и новые лица вызывали любопытство и немного волнения.', kind: 'Други придумали три знакомые вещи, которые можно взять с собой в мыслях: любимую игрушку, мамину улыбку и своё имя. С ними новое место становится знакомым.' },
    uk: { title: 'новий день', situation: 'Попереду був новий день у садочку. Незнайомі кімнати й нові обличчя викликали цікавість і трохи хвилювання.', kind: 'Друзі вигадали три знайомі речі, які можна взяти з собою в думках: улюблену іграшку, мамину усмішку та своє ім’я. З ними нове місце стає знайомим.' },
    en: { title: 'the new day', situation: 'There was a new day at kindergarten ahead. Unfamiliar rooms and new faces brought curiosity and a little worry.', kind: 'The friends thought of three familiar things to carry in their minds: a favourite toy, a parent’s smile, and their own name. With those, a new place turns into a known one.' },
  },
  sibling: {
    ru: { title: 'маленькое чудо', situation: 'Дома появился малыш, и взрослые часто спешили к нему. Иногда так хотелось, чтобы все заметили и старшего ребёнка тоже.', kind: 'Други придумали «особые десять минут» — время только для старшего, когда его слушают внимательно. Любви в доме не ста́ло меньше: её просто ста́ло по-другому много.' },
    uk: { title: 'маленьке диво', situation: 'У домі з’явився малюк, і дорослі часто поспішали до нього. Іноді так хотілося, щоб усі помітили і старшу дитину теж.', kind: 'Друзі вигадали «особливі десять хвилин» — час лише для старшого, коли його слухають уважно. Любові в домі не поменшало: її просто стало інакше багато.' },
    en: { title: 'the little wonder', situation: 'A baby had arrived in the house, and the grown-ups often hurried to him. Sometimes you wanted everyone to notice the older child too.', kind: 'The friends invented “ten special minutes” — time only for the older one, when someone listens properly. There was not less love in the house: there was simply a new kind of plenty.' },
  },
  doctor: {
    ru: { title: 'добрый доктор', situation: 'Скоро предстояла встреча с врачом, и волноваться было нормально. Взрослый рядом обещал объяснить, что будет происходить, и внимательно выслушать вопросы.', kind: 'Други разыграли больницу дома: сначала доктор-игрушка слушал дыхание, потом смешно светил фонариком. Когда знаешь, что будет, тревога становится меньше.' },
    uk: { title: 'добрий лікар', situation: 'Скоро мала бути зустріч із лікарем, і хвилюватися було нормально. Дорослий поруч обіцяв пояснити, що відбуватиметься, і уважно вислухати запитання.', kind: 'Друзі розіграли лікарню вдома: спершу лікар-іграшка слухав дихання, потім смішно світив ліхтариком. Коли знаєш, що буде далі, тривога стає меншою.' },
    en: { title: 'the kind doctor', situation: 'There was a doctor’s visit coming, and it was normal to feel worried. The grown-up nearby promised to explain everything and to listen to every question.', kind: 'The friends played hospital at home: first the toy doctor listened to breathing, then shone a torch in a funny way. When you know what will happen, the worry grows smaller.' },
  },
  emotions: {
    ru: { title: 'большие чувства', situation: 'Сегодня чувств оказалось так много, что хотелось остановиться и побыть рядом с кем-то надёжным.', kind: 'Други назвали чувства по именам: вот злость, вот обида, вот грусть. Каждое чувство получило своё место, и сразу ста́ло легче дышать.' },
    uk: { title: 'великі почуття', situation: 'Сьогодні почуттів було так багато, що хотілося зупинитися й побути поруч із кимось надійним.', kind: 'Друзі назвали почуття на ім’я: ось злість, ось образа, ось смуток. Кожне почуття отримало своє місце, і одразу стало легше дихати.' },
    en: { title: 'the big feelings', situation: 'Today there were so many feelings that it was good to stop and sit close to someone reliable.', kind: 'The friends named each feeling: here is anger, here is hurt, here is sadness. Every feeling got its own place, and breathing became easier at once.' },
  },
  friends: {
    ru: { title: 'верный друг', situation: 'Друзья немного спорили и теперь искали слова, чтобы снова понять друг друга.', kind: 'Други сказали друг другу по одному честному предложению и по одному доброму. Ссора оказалась меньше дружбы, и помириться получилось.' },
    uk: { title: 'вірний друг', situation: 'Друзі трохи посперечалися й тепер шукали слова, щоб знову зрозуміти одне одного.', kind: 'Друзі сказали одне одному по одному чесному реченню і по одному доброму. Сварка виявилася меншою за дружбу, і помиритися вдалося.' },
    en: { title: 'the faithful friend', situation: 'The friends had argued a little and were now looking for the words to understand each other again.', kind: 'Each friend said one honest sentence and one kind one. The quarrel turned out to be smaller than the friendship, and making up worked.' },
  },
  mistakes: {
    ru: { title: 'ещё одна попытка', situation: 'Не всё получилось с первого раза. Можно сделать перерыв, попросить о помощи и попробовать снова.', kind: 'Други разделили большое дело на три маленьких шага и отметили каждый. Ошибка оказалась не стеной, а ступенькой.' },
    uk: { title: 'ще одна спроба', situation: 'Не все вийшло з першого разу. Можна зробити перерву, попросити про допомогу й спробувати знову.', kind: 'Друзі поділили велику справу на три маленькі кроки і відзначили кожен. Помилка виявилася не стіною, а сходинкою.' },
    en: { title: 'one more try', situation: 'Not everything worked the first time. You can take a break, ask for help, and try again.', kind: 'The friends split the big task into three small steps and celebrated each one. The mistake turned out to be not a wall, but a stair.' },
  },
  kind: {
    ru: { title: 'тихое волшебство', situation: 'За окном тихо качались ветви, а на небе загорались первые сонные звёзды.', kind: 'Други просто сидели рядом и слушали вечер: как шуршит дерево, как дышит дом, как тихо становится на душе. Иногда самое нужное волшебство — это когда рядом есть свои.' },
    uk: { title: 'тихе диво', situation: 'За вікном тихенько гойдалися гілки, а на небі засвічувалися перші сонні зорі.', kind: 'Друзі просто сиділи поруч і слухали вечір: як шарудить дерево, як дихає дім, як тихо стає на душі. Іноді найпотрібніше диво — це коли поруч є свої.' },
    en: { title: 'the quiet magic', situation: 'Branches swayed softly outside, and the first sleepy stars appeared in the sky.', kind: 'The friends simply sat together and listened to the evening: the rustling tree, the breathing house, the quiet settling in the heart. Sometimes the magic you need most is having your people near.' },
  },
  custom: {
    ru: { title: 'сегодняшняя тайна', situation: 'Сегодня хотелось поговорить о том, что важно именно вашей семье.', kind: 'Други договорились: самое важное можно рассказывать медленно, а слушать — внимательно. Тогда любая тема становится понятнее и спокойнее.' },
    uk: { title: 'сьогоднішня таємниця', situation: 'Сьогодні хотілося поговорити про те, що важливо саме вашій родині.', kind: 'Друзі домовилися: найважливіше можна розповідати повільно, а слухати — уважно. Тоді будь-яка тема стає зрозумілішою і спокійнішою.' },
    en: { title: 'today’s little secret', situation: 'Today there was something your own family wanted to talk about.', kind: 'The friends agreed: the most important things can be told slowly and listened to carefully. Then any subject becomes clearer and calmer.' },
  },
};

// Финал-укладывание: короче для малышей, развёрнутее для старших.
const ENDING: Record<Age, Record<Language, string[]>> = {
  '2-3': {
    ru: ['Дом затих. Плед тёплый, подушка мягкая, глазки закрываются. Спокойной ночи.'],
    uk: ['Дім затих. Плед теплий, подушка м’яка, оченята заплющуються. На добраніч.'],
    en: ['The house grew quiet. The blanket is warm, the pillow is soft, little eyes are closing. Good night.'],
  },
  '4-5': {
    ru: ['Дом становился всё тише. Тёплый плед укрыл плечи, подушка бережно поддержала голову. Ветер затих, словно тоже собирался спать.', 'Веки тяжелели, дыхание становилось ровнее, и ночь нежно хранила покой до самого утра.'],
    uk: ['Дім ставав усе тихішим. Теплий плед укрив плечі, подушка дбайливо підтримала голову. Вітер затих, наче теж збирався спати.', 'Повіки важчали, дихання ставало рівнішим, і ніч ніжно берегла спокій до самого ранку.'],
    en: ['The house grew quieter and quieter. The warm blanket covered the shoulders, the pillow kindly held the head. The wind grew calm, as if it too were getting ready to sleep.', 'Eyelids grew heavy, breathing grew even, and the night kept everything safe until morning.'],
  },
  '6-8': {
    ru: ['Дом становился всё тише, и в этой тишине было слышно, как спокойно дышит тот, кто рядом. Тёплый плед укрыл плечи, подушка бережно поддержала голову.', 'День подошёл к концу и оставил после себя маленькое доброе чувство: всё важное сегодня получилось, а остальное можно продолжить завтра. Веки тяжелели, дыхание становилось ровнее, и ночь нежно хранила покой до самого утра.'],
    uk: ['Дім ставав усе тихішим, і в цій тиші було чути, як спокійно дихає той, хто поруч. Теплий плед укрив плечі, подушка дбайливо підтримала голову.', 'День добіг кінця і залишив по собі маленьке добре відчуття: усе важливе сьогодні вдалося, а решту можна продовжити завтра. Повіки важчали, дихання ставало рівнішим, і ніч ніжно берегла спокій до самого ранку.'],
    en: ['The house grew quieter, and in that quiet you could hear someone nearby breathing calmly. The warm blanket covered the shoulders, the pillow kindly held the head.', 'The day came to an end and left behind a small, good feeling: everything important worked out today, and the rest can continue tomorrow. Eyelids grew heavy, breathing grew even, and the night kept everything safe until morning.'],
  },
};

const cap = (s: string) => s.replace(/(^|[\s-])(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** Кто рядом: сказочный друг из каталога, иначе любимая игрушка из профиля. */
function friendOf(profile: Profile, language: Language): { name: string; trait: string; fem?: boolean; isToy?: boolean } {
  const friend = profile.friend ? FRIEND_WORDS[profile.friend] : null;
  const trait = profile.friend ? FRIEND_TRAIT[profile.friend] : null;
  const toy = profile.companion.trim();
  if (friend && trait) return { name: friend[language], trait: trait[language], fem: friend.fem };
  // любимая игрушка: слово вводит родитель, род неизвестен — поэтому в тексте
  // используется конструкция без «который/которая» (см. opening)
  if (language === 'uk') return { name: toy || 'улюблена іграшка', trait: '', isToy: true };
  if (language === 'en') return { name: toy || 'a favourite toy', trait: '', isToy: true };
  return { name: toy || 'любимая игрушка', trait: '', isToy: true };
}

/** Начало истории. Первые фразы сохранены дословно — на них опираются тесты. */
function opening(profile: Profile, language: Language, friend: { name: string; trait: string; fem?: boolean; isToy?: boolean }): string {
  const heroDef = profile.hero ? HERO_WORDS[profile.hero] : null;
  const name = cap(profile.name.trim());
  if (language === 'uk') {
    const who = heroDef ? `${heroDef.uk} на імʼя ${name}` : name;
    const friendLine = friend.isToy
      ? `Поруч завжди є вірний друг — ${friend.name}, і разом вони вміють втішати одне одного.`
      : `Поруч завжди є вірний друг — ${friend.name}, ${friend.fem ? 'яка' : 'який'} ${friend.trait}.`;
    return `В одному затишному домі живе ${who}. ${friendLine} Увечері вони люблять загортатися в плед і слухати, як затихає світ.`;
  }
  if (language === 'en') {
    const who = `${name}${heroDef ? ' the ' + heroDef.en : ''}`;
    const friendLine = friend.isToy
      ? `with a faithful friend nearby: ${friend.name}, who is always close and always comforting`
      : `with a faithful friend nearby: ${friend.name}, who ${friend.trait}`;
    return `In a cosy home lives ${who}, ${friendLine}. They love to snuggle under a blanket and listen as the world grows quiet.`;
  }
  const who = heroDef ? `${heroDef.fem ? 'жила ' : 'жил '}${heroDef.ru}` : 'жил ребёнок';
  const friendLine = friend.isToy
    ? `А рядом всегда был верный друг — ${friend.name}. Вместе они умели утешать друг друга.`
    : `А рядом всегда был верный друг — ${friend.name}, ${friend.fem ? 'которая' : 'который'} ${friend.trait}.`;
  return `В одном уютном доме ${who} по имени ${name}. ${friendLine} По вечерам они любили устраиваться под тёплым пледом и слушать, как засыпает мир.`;
}

/** Строка про вчерашнюю историю, если семья продолжает сказку. */
function continuationLine(continuation: string, language: Language, name: string): string {
  if (!continuation.trim()) return '';
  if (language === 'uk') return `Учорашня пригода вже почалася — сьогодні вона лагідно продовжується. ${cap(name)} пам’ятає, як усе було, і це зігріває.`;
  if (language === 'en') return `Yesterday’s adventure has already begun, and tonight it gently continues. ${cap(name)} remembers how it was, and that memory is warm.`;
  return `Вчерашнее приключение уже началось — сегодня оно тихо продолжается. ${cap(name)} помнит, как всё было, и от этого на душе теплее.`;
}

/** Тихая сцена вечера перед сном — общая часть, зависит только от возраста. */
function eveningLine(age: Age, language: Language): string {
  if (language === 'uk') return age === '2-3' ? 'Вечір тихий-тихий.' : 'Вечір стелив по дому м’яку тишу, і справи поволі відходили на завтра.';
  if (language === 'en') return age === '2-3' ? 'The evening was very, very quiet.' : 'The evening laid a soft quiet over the house, and the day’s worries slowly moved to tomorrow.';
  return age === '2-3' ? 'Вечер был тихий-тихий.' : 'Вечер стелил по дому мягкую тишину, и дневные дела потихоньку отходили до завтра.';
}

function titleFor(name: string, topic: Topic, language: Language): string {
  const scene = SCENES[topic]?.[language] ?? SCENES.kind[language];
  if (language === 'uk') return `${name} і ${scene.title}`;
  if (language === 'en') return `${cap(name)} and ${scene.title}`;
  return `${cap(name)} и ${scene.title}`;
}

export function demoStory(profile: Profile, topic: Topic, continuation = '', language: Language = 'ru') {
  const age: Age = (['2-3', '4-5', '6-8'] as Age[]).includes(profile.age) ? profile.age : '4-5';
  const name = profile.name.trim();
  const friend = friendOf(profile, language);
  const scene = SCENES[topic]?.[language] ?? SCENES.kind[language];
  const paragraphs = [
    opening(profile, language, friend),
    continuationLine(continuation, language, name),
    eveningLine(age, language),
    scene.situation,
    scene.kind,
    ...ENDING[age][language],
  ].filter(Boolean);
  return { title: titleFor(name, topic, language), text: paragraphs.join('\n\n') };
}
