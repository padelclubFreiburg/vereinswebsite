/** Bindings und Variablen des Workers (wrangler.jsonc). */
export type Environment = "development" | "test" | "production";

export interface Env {
  DB: D1Database;
  /** Cloudflare Email Sending, nur in production */
  MAIL?: SendEmail;
  REGISTER_LIMITER?: RateLimit;
  ENVIRONMENT: Environment;
  /** Adresse der Website, für Links in Mails (ohne Schrägstrich am Ende) */
  PUBLIC_URL: string;
  MAIL_FROM: string;
  MAIL_FROM_NAME: string;
  /** Cloudflare Access: Team-Domain, z. B. padelclub.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN: string;
  /** Cloudflare Access: Application Audience (AUD) der Admin-Anwendung */
  ACCESS_AUD: string;
  /** Worker-Secret, optional: kommagetrennte Admin-Adressen, zusätzlich zur Regel in Access */
  ADMIN_EMAILS?: string;
  /** Commit beim Deploy (wrangler deploy --var APP_VERSION:…), für /api/events/health */
  APP_VERSION?: string;
}

/** Was jede Aktion braucht: Bindings, die aktuelle Zeit und waitUntil für Arbeit nach der Antwort. */
export interface Ctx {
  env: Env;
  now: Date;
  waitUntil(promise: Promise<unknown>): void;
}
