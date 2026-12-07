/**
 * Outbox in D1 (wie bei der Liga, ADR 0005 dort): Jede Aktion legt ihre Mails im selben Batch
 * an wie die Änderung selbst. Versendet wird direkt danach (waitUntil) und per Cron alle
 * 5 Minuten für alles, was noch offen ist. Fehlversuche werden mit wachsendem Abstand
 * wiederholt, nach 5 Versuchen steht die Mail auf „failed“ (im Admin sichtbar).
 */
import { findEvent } from "../config/events";
import type { Env } from "../env";
import { addMinutes, iso } from "../lib/time";
import { createMailProvider } from "./provider";
import { EXPECTED_STATUS, renderMail, type Template } from "./templates";

const MAX_ATTEMPTS = 5;
const BACKOFF_MINUTES = [1, 5, 15, 60];
const LOCK_MINUTES = 2;

const NEW_ID = "lower(hex(randomblob(16)))";

/**
 * Mail an eine Anmeldung, nur wenn sie (noch) den erwarteten Status hat.
 * template "by_status": confirmed → confirmed, waitlist → waitlist (Modus first_come).
 */
export function enqueueForRegistration(
  db: D1Database,
  p: { registrationId: string; template: Template | "by_status"; dedupeKey: string; now: Date },
): D1PreparedStatement {
  // ?4 kommt immer im SQL vor (SQLite lehnt gebundene, aber unbenutzte Parameter ab).
  const templateSql = "COALESCE(?4, CASE status WHEN 'confirmed' THEN 'confirmed' ELSE 'waitlist' END)";
  return db
    .prepare(
      `INSERT OR IGNORE INTO mail_outbox (id, dedupe_key, event_id, registration_id, template, recipient, data, status, attempts, next_attempt_at, created_at)
       SELECT ${NEW_ID}, ?1, event_id, id, ${templateSql}, email, '{}', 'pending', 0, ?2, ?2 FROM registration WHERE id = ?3`,
    )
    .bind(p.dedupeKey, iso(p.now), p.registrationId, p.template === "by_status" ? null : p.template);
}

/** Mails an alle Anmeldungen eines Events mit diesem Status (z. B. Ergebnis der Losung). */
export function enqueueForStatus(
  db: D1Database,
  p: { eventId: string; status: string; template: Template; dedupePrefix: string; now: Date; changedAt?: Date },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO mail_outbox (id, dedupe_key, event_id, registration_id, template, recipient, data, status, attempts, next_attempt_at, created_at)
       SELECT ${NEW_ID}, ?1 || id || COALESCE(':' || ?6, ''), event_id, id, ?2, email, '{}', 'pending', 0, ?3, ?3
       FROM registration WHERE event_id = ?4 AND status = ?5 AND (?6 IS NULL OR status_changed_at = ?6)`,
    )
    .bind(p.dedupePrefix, p.template, iso(p.now), p.eventId, p.status, p.changedAt ? iso(p.changedAt) : null);
}

/** Mail ohne Anmeldung (Testmail). */
export function enqueueDirect(
  db: D1Database,
  p: { eventId: string; template: Template; recipient: string; dedupeKey: string; now: Date },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO mail_outbox (id, dedupe_key, event_id, registration_id, template, recipient, data, status, attempts, next_attempt_at, created_at)
       VALUES (${NEW_ID}, ?1, ?2, NULL, ?3, ?4, '{}', 'pending', 0, ?5, ?5)`,
    )
    .bind(p.dedupeKey, p.eventId, p.template, p.recipient, iso(p.now));
}

interface OutboxRow {
  id: string;
  event_id: string;
  registration_id: string | null;
  template: Template;
  recipient: string;
  attempts: number;
}

interface RegistrationMailRow {
  status: string;
  first_name: string;
  cancel_token: string;
  rank: number | null;
  event_id: string;
}

export interface OutboxResult {
  sent: number;
  skipped: number;
  failed: number;
  retry: number;
}

/** Arbeitet fällige Mails ab (höchstens limit). Mehrere Läufe gleichzeitig sind sicher (Sperre je Mail). */
export async function processOutbox(env: Env, now: Date, limit = 40): Promise<OutboxResult> {
  const result: OutboxResult = { sent: 0, skipped: 0, failed: 0, retry: 0 };
  const nowIso = iso(now);
  const { results } = await env.DB.prepare(
    `SELECT id, event_id, registration_id, template, recipient, attempts FROM mail_outbox
     WHERE status = 'pending' AND next_attempt_at <= ?1 AND (locked_until IS NULL OR locked_until < ?1)
     ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(nowIso, limit)
    .all<OutboxRow>();
  if (results.length === 0) return result;

  const provider = createMailProvider(env);
  const lockUntil = iso(addMinutes(now, LOCK_MINUTES));

  for (const row of results) {
    const claim = await env.DB.prepare(
      `UPDATE mail_outbox SET locked_until = ?1 WHERE id = ?2 AND status = 'pending' AND (locked_until IS NULL OR locked_until < ?3)`,
    )
      .bind(lockUntil, row.id, nowIso)
      .run();
    if (claim.meta.changes !== 1) continue;

    try {
      const event = findEvent(env, row.event_id);
      if (!event) throw new Error(`Event ${row.event_id} gibt es nicht mehr in der Konfiguration`);

      let ctx = { event, publicUrl: env.PUBLIC_URL, now } as Parameters<typeof renderMail>[1];
      const expected = EXPECTED_STATUS[row.template];
      if (row.registration_id) {
        const reg = await env.DB.prepare(
          `SELECT status, first_name, cancel_token, rank, event_id FROM registration WHERE id = ?1`,
        )
          .bind(row.registration_id)
          .first<RegistrationMailRow>();
        if (!reg || (expected && reg.status !== expected)) {
          await finish(env, row.id, "skipped", now, "Status der Anmeldung hat sich vor dem Versand geändert");
          result.skipped++;
          continue;
        }
        let waitlistPosition: number | null = null;
        if (reg.status === "waitlist") {
          const pos = await env.DB.prepare(
            `SELECT COUNT(*) AS n FROM registration WHERE event_id = ?1 AND status = 'waitlist' AND rank < ?2`,
          )
            .bind(reg.event_id, reg.rank ?? 0)
            .first<{ n: number }>();
          waitlistPosition = (pos?.n ?? 0) + 1;
        }
        ctx = { ...ctx, firstName: reg.first_name, cancelToken: reg.cancel_token, waitlistPosition };
      }

      const mail = renderMail(row.template, ctx);
      await provider.send({ to: row.recipient, ...mail });
      await finish(env, row.id, "sent", now);
      result.sent++;
    } catch (err) {
      const attempts = row.attempts + 1;
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      console.error(`Mail ${row.id} (${row.template}) fehlgeschlagen, Versuch ${attempts}: ${message}`);
      if (attempts >= MAX_ATTEMPTS) {
        await env.DB.prepare(
          `UPDATE mail_outbox SET status = 'failed', attempts = ?1, last_error = ?2, locked_until = NULL WHERE id = ?3`,
        )
          .bind(attempts, message, row.id)
          .run();
        result.failed++;
      } else {
        const next = addMinutes(now, BACKOFF_MINUTES[attempts - 1] ?? 60);
        await env.DB.prepare(
          `UPDATE mail_outbox SET attempts = ?1, last_error = ?2, next_attempt_at = ?3, locked_until = NULL WHERE id = ?4`,
        )
          .bind(attempts, message, iso(next), row.id)
          .run();
        result.retry++;
      }
    }
  }
  return result;
}

async function finish(env: Env, id: string, status: "sent" | "skipped", now: Date, note?: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE mail_outbox SET status = ?1, sent_at = ?2, attempts = attempts + 1, locked_until = NULL, last_error = ?3 WHERE id = ?4`,
  )
    .bind(status, iso(now), note ?? null, id)
    .run();
}
