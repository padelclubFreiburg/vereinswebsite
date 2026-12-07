/**
 * Mailversand hinter einem Interface (wie bei der Liga): Cloudflare Email Sending in production,
 * Konsole lokal und in Tests. Ein anderer Dienst (z. B. Resend) wäre eine neue Klasse.
 */
import type { Env } from "../env";

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface MailProvider {
  readonly name: string;
  send(mail: OutgoingMail): Promise<void>;
}

/** Marker in der Konsole, an dem Tests verschickte Mails erkennen. */
export const LOG_MAIL_MARKER = "[pcf-events-mail]";

/** Nur lokal und in Tests (keine Personendaten in Logs von production). */
class LogMailProvider implements MailProvider {
  readonly name = "log";
  async send(mail: OutgoingMail): Promise<void> {
    console.log(`${LOG_MAIL_MARKER} ${JSON.stringify({ to: mail.to, subject: mail.subject, text: mail.text })}`);
  }
}

class CloudflareMailProvider implements MailProvider {
  readonly name = "cloudflare";
  constructor(
    private readonly binding: SendEmail,
    private readonly from: string,
    private readonly fromName: string,
  ) {}

  async send(mail: OutgoingMail): Promise<void> {
    await this.binding.send({
      from: { name: this.fromName, email: this.from },
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  }
}

class NotConfiguredMailProvider implements MailProvider {
  readonly name = "not-configured";
  async send(): Promise<void> {
    throw new Error("Mailversand ist nicht eingerichtet (Binding MAIL oder MAIL_FROM fehlt)");
  }
}

export function createMailProvider(env: Env): MailProvider {
  if (env.ENVIRONMENT !== "production") return new LogMailProvider();
  return env.MAIL && env.MAIL_FROM
    ? new CloudflareMailProvider(env.MAIL, env.MAIL_FROM, env.MAIL_FROM_NAME || "Padel Club Freiburg")
    : new NotConfiguredMailProvider();
}
