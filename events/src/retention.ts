/**
 * Speicherfristen (Datenschutzerklärung, Abschnitt 5). Läuft täglich per Cron (wrangler.jsonc).
 *
 * - Anmeldungen und Änderungsprotokoll: 5 Jahre nach der Anmeldung, also spätestens 5 Jahre nach
 *   der Veranstaltung (Entscheidung Fabio, 7.12.2026)
 * - Mail-Outbox (Versandprotokoll mit Empfängeradresse): 90 Tage nach dem Anlegen, sobald erledigt
 * - Einladungen (interne Notiz, wer sie erstellt hat): 5 Jahre nach dem Erstellen, wie die Anmeldungen
 *
 * Ändert sich eine Frist, auch die Datenschutzerklärung (src/pages/datenschutz.astro) anpassen.
 */
import type { Env } from "./env";
import { addMinutes, iso } from "./lib/time";

/** Täglicher Cron (muss zu wrangler.jsonc passen); alle anderen Cron-Läufe arbeiten die Outbox ab. */
export const RETENTION_CRON = "30 2 * * *";

export const RETENTION = {
  registrationYears: 5,
  mailDays: 90,
} as const;

/** Stichtage: Alles, was vorher angelegt wurde, wird gelöscht. */
export function retentionCutoffs(now: Date): { registrations: Date; mails: Date } {
  const registrations = new Date(now.getTime());
  registrations.setUTCFullYear(registrations.getUTCFullYear() - RETENTION.registrationYears);
  return { registrations, mails: addMinutes(now, -RETENTION.mailDays * 24 * 60) };
}

export interface RetentionResult {
  registrations: number;
  auditEntries: number;
  mails: number;
  eventStates: number;
  invitations: number;
}

export async function runRetention(env: Env, now: Date): Promise<RetentionResult> {
  const cut = retentionCutoffs(now);
  const reg = iso(cut.registrations);
  const mails = iso(cut.mails);
  const db = env.DB;
  const results = await db.batch([
    // Mails zu Anmeldungen, die gleich gelöscht werden, unabhängig vom Alter der Mail
    db.prepare(`DELETE FROM mail_outbox WHERE registration_id IN (SELECT id FROM registration WHERE created_at < ?1)`).bind(reg),
    // Erledigte Mails nach 90 Tagen. Offene bleiben, bis sie verschickt oder endgültig fehlgeschlagen sind.
    db.prepare(`DELETE FROM mail_outbox WHERE status IN ('sent', 'skipped', 'failed') AND created_at < ?1`).bind(mails),
    db.prepare(`DELETE FROM audit_log WHERE created_at < ?1`).bind(reg),
    db.prepare(`DELETE FROM registration WHERE created_at < ?1`).bind(reg),
    // Zustand der Losung enthält die Adresse des Admins
    db.prepare(`DELETE FROM event_state WHERE updated_at < ?1`).bind(reg),
    db.prepare(`DELETE FROM invitation WHERE created_at < ?1`).bind(reg),
  ]);
  const changes = (i: number) => results[i]?.meta.changes ?? 0;
  return { mails: changes(0) + changes(1), auditEntries: changes(2), registrations: changes(3), eventStates: changes(4), invitations: changes(5) };
}
