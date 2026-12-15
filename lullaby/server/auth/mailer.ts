// server/auth/mailer.ts — отправка писем родителям ТОЛЬКО (PR-03, MASTER §2.1).
// Провайдер email не выбран («конкретные сервисы — после оценки»): интерфейс + два
// рабочих механизма: ConsoleMailer (dev/prod до подключения провайдера, пишет в лог)
// и TestMailer (собирает письма для проверок). Внешние платные сервисы не подключаются.
export interface MailMessage {
  to: string;
  subject: string;
  body: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export class ConsoleMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    // Содержимое письма — только для родителя; не логируем детские данные (их здесь нет).
    console.log(`[mailer] to=${message.to} subject=${JSON.stringify(message.subject)}`);
    console.log(message.body);
  }
}

export class TestMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
  lastTo(to: string): MailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}

let current: Mailer = new ConsoleMailer();

export function getMailer(): Mailer {
  return current;
}

export function setMailer(mailer: Mailer): void {
  current = mailer;
}
