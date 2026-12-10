import type {Language} from '@/lib/types';

const dictionary={
  ru:{
    brand:'Тропа Чудес',englishBrand:'WonderPath',tagline:'КНИГА-ПРИКЛЮЧЕНИЕ, ГДЕ ТЫ — РЕЖИССЁР',home:'Приключения',archive:'Архив сказок',trophyHall:'Зал трофеев',
    greeting:'Привет,',heroFallback:'Герой',lead:'Сегодня ты выбираешь, как будет разворачиваться чудо.',childName:'Имя героя',namePlaceholder:'Например, Маша',age:'Возраст героя',age46:'4–6 лет',age79:'7–9 лет',
    chooseAdventure:'Выбери своё приключение',chooseSubtitle:'Три волшебных мира. Четыре главы. А главную роль сыграешь ты.',world:'Мир',storyRoute:'МАРШРУТ СКАЗКИ',yourTurn:'ТВОЙ ХОД',chapterCaption:'ГЛАВА',trophyEyebrow:'02 / КОЛЛЕКЦИЯ',archiveEyebrow:'03 / АРХИВ',liveBadge:'В ЭФИРЕ',mainNavigation:'Основная навигация',languageSelector:'Выбор языка',closeLabel:'Закрыть',companion:'Спутник',chapterCount:'4 главы',locked:'Скоро откроется',unlocked:'Можно играть',completed:'Пройдено',start:'Начать приключение',resume:'Продолжить',replay:'Пройти ещё раз',
    map:'Карта приключения',chapter:'Глава',level1:'Завязка',level2:'Испытание',level3:'Хранитель тайны',level4:'Финал сезона',current:'Ты здесь',done:'Пройдено',waiting:'Впереди',
    director:'Пульт режиссёра',directorHint:'Выбери настроение следующей сцены',magic:'Волшебно',magicHint:'Тайна и мерцание',funny:'Весело',funnyHint:'Солнечно и смешно',epic:'Эпично',epicHint:'Большой размах',music:'Фоновая мелодия',musicOn:'Музыка включена',musicOff:'Музыка выключена',
    backpack:'Рюкзак героя',backpackHint:'Три вещи, которые помогут в пути',emptySlot:'Пустой кармашек',foundItem:'Новая находка!',useItem:'Можно применить в следующей главе',
    storySourceGemini:'Новая сцена от Gemini',storySourcePreset:'Готовая сказка',generating:'Пишем следующую сцену…',readAloud:'Слушать главу',stopReading:'Остановить чтение',chooseAction:'Что ты выберешь?',nextChapter:'Перевернуть страницу',
    finalMark:'Финальная глава',trophy:'Твой титул героя',finishSeason:'В Зал Трофеев',seasonComplete:'Приключение завершено!',nextUnlocked:'На карте открылся новый мир.',backToMap:'Вернуться к карте',
    emptyTrophies:'Пока ни одного трофея',emptyTrophiesHint:'Заверши первое приключение — и титул появится здесь.',emptyArchive:'Твои сказки только начинаются',emptyArchiveHint:'Здесь будут храниться завершённые приключения.',
    archiveTitle:'Память о путешествиях',archiveDate:'Завершено',archiveSummary:'Последняя глава',
    storageNote:'Прогресс, рюкзак и сказки хранятся только в этом браузере.',privacyNote:'Не вводи личные или секретные данные. Истории отправляются в Gemini только если родитель добавил API-ключ.',
    demoNote:'Встроенные сказки работают без API-ключа.',mapReturn:'К приключениям',loading:'Готовим волшебную книгу…',error:'Не удалось получить сцену. Открываю готовую сказку.',
    worlds:'Открытые миры',trophiesCount:'трофеев',chaptersProgress:'главы',newChapter:'Новая глава',more:'Читать дальше',tip:'Совет режиссёру',tipText:'Смени настроение — цвет мира и мелодия сразу изменятся. Следующая сцена тоже учтёт твой выбор.',
    ageSmall:'Короткие предложения и простые слова',ageBig:'Чуть больше загадок и подробностей',startOver:'Сбросить прогресс',confirmReset:'Сбросить весь прогресс в этом браузере?',
  },
  uk:{
    brand:'Стежка Див',englishBrand:'WonderPath',tagline:'КНИГА-ПРИГОДА, ДЕ ТИ — РЕЖИСЕР',home:'Пригоди',archive:'Архів казок',trophyHall:'Зала трофеїв',
    greeting:'Привіт,',heroFallback:'Друже',lead:'Сьогодні ти обираєш, як розгортатиметься диво.',childName:'Ім’я героя',namePlaceholder:'Наприклад, Марійка',age:'Вік героя',age46:'4–6 років',age79:'7–9 років',
    chooseAdventure:'Обери свою пригоду',chooseSubtitle:'Три чарівні світи. Чотири глави. А головну роль зіграєш ти.',world:'Світ',storyRoute:'МАРШРУТ ПРИГОДИ',yourTurn:'ТВІЙ ХІД',chapterCaption:'ГЛАВА',trophyEyebrow:'02 / КОЛЕКЦІЯ',archiveEyebrow:'03 / АРХІВ',liveBadge:'НАЖИВО',mainNavigation:'Основна навігація',languageSelector:'Вибір мови',closeLabel:'Закрити',companion:'Супутник',chapterCount:'4 глави',locked:'Скоро відкриється',unlocked:'Можна грати',completed:'Пройдено',start:'Почати пригоду',resume:'Продовжити',replay:'Пройти ще раз',
    map:'Мапа пригоди',chapter:'Глава',level1:'Зав’язка',level2:'Випробування',level3:'Хранитель таємниці',level4:'Фінал сезону',current:'Ти тут',done:'Пройдено',waiting:'Попереду',
    director:'Пульт режисера',directorHint:'Обери настрій наступної сцени',magic:'Чарівно',magicHint:'Таємниця й мерехтіння',funny:'Весело',funnyHint:'Сонячно й кумедно',epic:'Епічно',epicHint:'Величний розмах',music:'Фонова мелодія',musicOn:'Музика увімкнена',musicOff:'Музику вимкнено',
    backpack:'Рюкзак героя',backpackHint:'Три речі, що допоможуть у мандрах',emptySlot:'Порожня кишенька',foundItem:'Нова знахідка!',useItem:'Можна використати в наступній главі',
    storySourceGemini:'Нова сцена від Gemini',storySourcePreset:'Готова казка',generating:'Пишемо наступну сцену…',readAloud:'Слухати главу',stopReading:'Зупинити читання',chooseAction:'Що ти обереш?',nextChapter:'Перегорнути сторінку',
    finalMark:'Фінальна глава',trophy:'Твій титул героя',finishSeason:'До Зали трофеїв',seasonComplete:'Пригоду завершено!',nextUnlocked:'На мапі відкрився новий світ.',backToMap:'Повернутися до мапи',
    emptyTrophies:'Поки що жодного трофея',emptyTrophiesHint:'Заверши першу пригоду — і титул з’явиться тут.',emptyArchive:'Твої казки лише починаються',emptyArchiveHint:'Тут зберігатимуться завершені пригоди.',
    archiveTitle:'Спогади про мандрівки',archiveDate:'Завершено',archiveSummary:'Остання глава',
    storageNote:'Прогрес, рюкзак і казки зберігаються лише в цьому браузері.',privacyNote:'Не вводь особисті чи таємні дані. Історії надсилаються до Gemini лише якщо дорослі додали API-ключ.',
    demoNote:'Вбудовані казки працюють без API-ключа.',mapReturn:'До пригод',loading:'Готуємо чарівну книгу…',error:'Не вдалося отримати сцену. Відкриваю готову казку.',
    worlds:'Відкриті світи',trophiesCount:'трофеїв',chaptersProgress:'глави',newChapter:'Нова глава',more:'Читати далі',tip:'Порада режисеру',tipText:'Зміни настрій — колір світу й мелодія одразу зміняться. Наступна сцена теж врахує твій вибір.',
    ageSmall:'Короткі речення та прості слова',ageBig:'Трохи більше загадок і подробиць',startOver:'Скинути прогрес',confirmReset:'Скинути весь прогрес у цьому браузері?',
  },
  en:{
    brand:'WonderPath',englishBrand:'WONDERPATH',tagline:'A STORYBOOK ADVENTURE YOU DIRECT',home:'Adventures',archive:'Story archive',trophyHall:'Trophy Hall',
    greeting:'Hello,',heroFallback:'Hero',lead:'Today, you decide how the wonder unfolds.',childName:'Hero’s name',namePlaceholder:'For example, Sam',age:'Hero’s age',age46:'Ages 4–6',age79:'Ages 7–9',
    chooseAdventure:'Choose your adventure',chooseSubtitle:'Three enchanted worlds. Four chapters. You play the starring role.',world:'World',storyRoute:'STORY ROUTE',yourTurn:'YOUR TURN',chapterCaption:'CHAPTER',trophyEyebrow:'02 / COLLECTION',archiveEyebrow:'03 / JOURNAL',liveBadge:'LIVE',mainNavigation:'Main navigation',languageSelector:'Language selector',closeLabel:'Close',companion:'Companion',chapterCount:'4 chapters',locked:'Unlocks soon',unlocked:'Ready to play',completed:'Completed',start:'Start adventure',resume:'Continue',replay:'Play again',
    map:'Adventure map',chapter:'Chapter',level1:'The beginning',level2:'The challenge',level3:'Keeper of secrets',level4:'Season finale',current:'You are here',done:'Complete',waiting:'Up next',
    director:'Director’s console',directorHint:'Set the mood for the next scene',magic:'Magical',magicHint:'Mysterious and glowing',funny:'Funny',funnyHint:'Sunny and silly',epic:'Epic',epicHint:'Grand and exciting',music:'Background melody',musicOn:'Music is on',musicOff:'Music is off',
    backpack:'Hero backpack',backpackHint:'Three treasures for the journey',emptySlot:'Empty pocket',foundItem:'A new discovery!',useItem:'Ready to use in the next chapter',
    storySourceGemini:'A new scene by Gemini',storySourcePreset:'Ready-made story',generating:'Writing the next scene…',readAloud:'Read this chapter',stopReading:'Stop reading',chooseAction:'What will you choose?',nextChapter:'Turn the page',
    finalMark:'Final chapter',trophy:'Your hero title',finishSeason:'Visit the Trophy Hall',seasonComplete:'Adventure complete!',nextUnlocked:'A new world has opened on your map.',backToMap:'Return to the map',
    emptyTrophies:'No trophies yet',emptyTrophiesHint:'Finish your first adventure and your title will appear here.',emptyArchive:'Your stories are just beginning',emptyArchiveHint:'Completed adventures will be saved here.',
    archiveTitle:'Memories of your journeys',archiveDate:'Completed',archiveSummary:'Final chapter',
    storageNote:'Progress, backpack, and stories stay in this browser.',privacyNote:'Do not enter private or secret information. Stories are sent to Gemini only if a parent adds an API key.',
    demoNote:'The built-in adventures work without an API key.',mapReturn:'Back to adventures',loading:'Preparing your storybook…',error:'Could not get a new scene. Opening the ready-made story.',
    worlds:'Worlds unlocked',trophiesCount:'trophies',chaptersProgress:'chapters',newChapter:'New chapter',more:'Read on',tip:'Director’s tip',tipText:'Change the mood to shift the colors and melody. Your choice will shape the next scene too.',
    ageSmall:'Short sentences and simple words',ageBig:'A few more mysteries and details',startOver:'Reset progress',confirmReset:'Reset all progress in this browser?',
  },
} as const;

export type UiKey=keyof typeof dictionary.ru;
export const t=(language:Language,key:UiKey)=>dictionary[language][key];
export const languageNames:Record<Language,string>={ru:'РУС',uk:'УКР',en:'ENG'};
export const moodMeta:Record<Language,Record<'magic'|'funny'|'epic',{label:string;hint:string;emoji:string}>>={
  ru:{magic:{label:'Волшебно',hint:'Тайна и мерцание',emoji:'🔮'},funny:{label:'Весело',hint:'Солнечно и смешно',emoji:'☀️'},epic:{label:'Эпично',hint:'Большой размах',emoji:'⚡'}},
  uk:{magic:{label:'Чарівно',hint:'Таємниця й мерехтіння',emoji:'🔮'},funny:{label:'Весело',hint:'Сонячно й кумедно',emoji:'☀️'},epic:{label:'Епічно',hint:'Величний розмах',emoji:'⚡'}},
  en:{magic:{label:'Magical',hint:'Mysterious and glowing',emoji:'🔮'},funny:{label:'Funny',hint:'Sunny and silly',emoji:'☀️'},epic:{label:'Epic',hint:'Grand and exciting',emoji:'⚡'}},
};
