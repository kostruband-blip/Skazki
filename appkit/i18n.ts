export type Lang = 'ru' | 'uk' | 'en';
export const LANGS: Lang[] = ['ru', 'uk', 'en'];
type Dict = Record<string, string>;
export const UI: Record<Lang, Dict> = {
  ru: {
    start: 'Начать', next: 'Дальше', back: 'Назад', again: 'Играть снова',
    step: 'Шаг', of: 'из', question: 'Вопрос', ageLabel: 'Возраст', ageYears: 'лет',
    correct: 'Верно!', almost: 'Почти! Посмотри ещё раз', choose: 'Выбери один ответ',
    listen: 'Послушать', repeat: 'Я повторил!', readHint: 'Нажми на слог — и услышь его',
    score: 'Правильных ответов', finish: 'Финиш!', moodJoy: 'Молодец!',
    moodSupport: 'Ничего страшного, попробуй ещё раз',
    proTitle: 'Открой полный курс',
    proText: 'Первые задания бесплатны. Полный курс, PDF-памятка для печати и грамота с именем — в Telegram.',
    proBtn: 'Открыть в Telegram',
    proNote: 'Полный курс выдаётся в Telegram-боте. На сайте оплаты нет.',
    diplomaFor: 'Грамота для', diplomaNamePlaceholder: 'Введи имя',
    diplomaPrint: 'Забрать версию для печати в Telegram',
    diplomaSaved: 'Имя хранится только в этом браузере.',
    talenookTitle: 'Ещё игры от TaleNook',
    talenookText: 'Больше бесплатных детских игр и сказок — в каталоге TaleNook.',
    moreApps: 'Ещё наши игры', welcomeBack: 'С возвращением!', replay: 'Пройти заново'
  },
  uk: {
    start: 'Почати', next: 'Далі', back: 'Назад', again: 'Грати знову',
    step: 'Крок', of: 'з', question: 'Запитання', ageLabel: 'Вік', ageYears: 'років',
    correct: 'Вірно!', almost: 'Майже! Подивись на відповідь ще раз', choose: 'Обери одну відповідь',
    listen: 'Послухати', repeat: 'Я повторив!', readHint: 'Натисни на склад — і почуєш його',
    score: 'Правильних відповідей', finish: 'Фініш!', moodJoy: 'Молодець!',
    moodSupport: 'Нічого страшного, спробуй ще раз',
    proTitle: 'Відкрий повний курс',
    proText: 'Перші завдання безкоштовні. Повний курс, PDF-пам’ятка для друку та грамота з ім’ям — у Telegram.',
    proBtn: 'Відкрити в Telegram',
    proNote: 'Повний курс видається в Telegram-боті. На сайті оплати немає.',
    diplomaFor: 'Грамота для', diplomaNamePlaceholder: 'Введи ім’я',
    diplomaPrint: 'Забрати версію для друку в Telegram',
    diplomaSaved: 'Ім’я зберігається лише в цьому браузері.',
    talenookTitle: 'Ще ігри від TaleNook',
    talenookText: 'Більше безкоштовних дитячих ігор і казок — у каталозі TaleNook.',
    moreApps: 'Ще наші ігри', welcomeBack: 'З поверненням!', replay: 'Пройти ще раз'
  },
  en: {
    start: 'Start', next: 'Next', back: 'Back', again: 'Play again',
    step: 'Step', of: 'of', question: 'Question', ageLabel: 'Ages', ageYears: 'years',
    correct: 'Correct!', almost: 'Almost! Take another look', choose: 'Choose one answer',
    listen: 'Listen', repeat: 'I repeated it!', readHint: 'Tap a syllable to hear it',
    score: 'Correct answers', finish: 'Finished!', moodJoy: 'Well done!',
    moodSupport: 'No worries, try again',
    proTitle: 'Unlock the full course',
    proText: 'First activities are free. The full course, a printable PDF tip sheet and a named certificate wait in Telegram.',
    proBtn: 'Open in Telegram',
    proNote: 'The full course is issued by our Telegram bot. No payments on this site.',
    diplomaFor: 'Certificate for', diplomaNamePlaceholder: 'Type a name',
    diplomaPrint: 'Get the printable version in Telegram',
    diplomaSaved: 'The name stays only in this browser.',
    talenookTitle: 'More games from TaleNook',
    talenookText: 'More free kids games and stories in the TaleNook catalog.',
    moreApps: 'More of our games', welcomeBack: 'Welcome back!', replay: 'Play again'
  }
};
export function t(lang: Lang, key: string): string { return UI[lang][key] ?? UI.ru[key] ?? key; }
