/**
 * Anmeldungen: anmelden, abmelden, nachrücken, losen, veröffentlichen, Admin-Aktionen.
 * Jede Änderung läuft als ein D1-Batch (eine Transaktion) zusammen mit Audit-Eintrag und Mails.
 * Bedingungen stehen im SQL selbst (z. B. „nur wenn noch ein Platz frei ist“), damit gleichzeitige
 * Anfragen keine Plätze doppelt vergeben.
 */
import type { EventConfig } from "./config/types";
import { findEvent } from "./config/events";
import { ACTIVE_STATUSES, assignmentActive, cancellationOpen, phaseOf, type EventState, type Phase, type RegistrationStatus } from "./domain/phase";
import { draw } from "./domain/lottery";
import { invitationExpiry, invitationPlacement, invitationState, invitationUrl, looksLikeToken, type InvitationStatus } from "./domain/invitation";
import { validateRegistration } from "./domain/validate";
import type { Ctx } from "./env";
import { newId, randomToken } from "./lib/crypto";
import { AppError } from "./lib/errors";
import { formatBerlin, iso } from "./lib/time";
import { enqueueDirect, enqueueForRegistration, enqueueForStatus, processOutbox } from "./mail/outbox";

export interface RegistrationRow {
  id: string;
  event_id: string;
  status: RegistrationStatus;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  gender: string | null;
  level: number | null;
  note: string | null;
  photo_consent: number;
  extra: string;
  seeded: number;
  rank: number | null;
  cancel_token: string;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
  status_changed_at: string;
}

type Counts = Record<RegistrationStatus, number>;

/* ───────────────────────── Lesen ───────────────────────── */

export async function loadState(ctx: Ctx, eventId: string): Promise<EventState | null> {
  return ctx.env.DB.prepare(`SELECT drawn_at, drawn_by, published_at, published_by FROM event_state WHERE event_id = ?1`)
    .bind(eventId)
    .first<EventState>();
}

export async function countByStatus(ctx: Ctx, eventId: string): Promise<Counts> {
  const counts: Counts = { registered: 0, confirmed: 0, waitlist: 0, cancelled: 0, excluded: 0 };
  const { results } = await ctx.env.DB.prepare(
    `SELECT status, COUNT(*) AS n FROM registration WHERE event_id = ?1 GROUP BY status`,
  )
    .bind(eventId)
    .all<{ status: RegistrationStatus; n: number }>();
  for (const r of results) counts[r.status] = r.n;
  return counts;
}

async function phaseNow(ctx: Ctx, event: EventConfig): Promise<{ state: EventState | null; phase: Phase }> {
  const state = await loadState(ctx, event.id);
  return { state, phase: phaseOf(event, state, ctx.now) };
}

async function waitlistPosition(ctx: Ctx, eventId: string, rank: number | null): Promise<number> {
  const row = await ctx.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM registration WHERE event_id = ?1 AND status = 'waitlist' AND rank < ?2`,
  )
    .bind(eventId, rank ?? 0)
    .first<{ n: number }>();
  return (row?.n ?? 0) + 1;
}

/* ───────────────────────── Hilfen ───────────────────────── */

function audit(
  ctx: Ctx,
  p: { eventId: string; registrationId?: string | null; action: string; actor: string; details?: unknown; onlyIfStatus?: RegistrationStatus },
): D1PreparedStatement {
  const nowIso = iso(ctx.now);
  const details = p.details === undefined ? null : JSON.stringify(p.details);
  if (p.onlyIfStatus && p.registrationId) {
    // Nur protokollieren, wenn die Änderung im selben Batch wirklich passiert ist.
    return ctx.env.DB.prepare(
      `INSERT INTO audit_log (event_id, registration_id, action, actor, details, created_at)
       SELECT event_id, id, ?1, ?2, ?3, ?4 FROM registration WHERE id = ?5 AND status = ?6 AND status_changed_at = ?4`,
    ).bind(p.action, p.actor, details, nowIso, p.registrationId, p.onlyIfStatus);
  }
  return ctx.env.DB.prepare(
    `INSERT INTO audit_log (event_id, registration_id, action, actor, details, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
  ).bind(p.eventId, p.registrationId ?? null, p.action, p.actor, details, nowIso);
}

/** Mails direkt nach der Antwort verschicken; was dabei nicht klappt, holt der Cron nach. */
function dispatch(ctx: Ctx, limit = 40): void {
  ctx.waitUntil(
    processOutbox(ctx.env, ctx.now, limit).catch((err) =>
      console.error("Mailversand nach Aktion fehlgeschlagen", err instanceof Error ? err.message : String(err)),
    ),
  );
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

const DUPLICATE_MESSAGE = "Mit dieser E-Mail-Adresse gibt es schon eine Anmeldung. Schau in deine Mails oder schreib uns.";

/**
 * Rückt bis zu `slots` Personen von der Warteliste nach (Reihenfolge rank). Jede Anweisung prüft
 * selbst, ob noch ein Platz frei ist; der Batch zählt dabei die vorherigen Änderungen mit.
 */
function promoteStatements(
  ctx: Ctx,
  event: EventConfig,
  slots: number,
  actor: string,
  withMail: boolean,
): { stmts: D1PreparedStatement[]; updates: number } {
  if (slots <= 0) return { stmts: [], updates: 0 };
  const nowIso = iso(ctx.now);
  const db = ctx.env.DB;
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < slots; i++) {
    stmts.push(
      db
        .prepare(
          `UPDATE registration SET status = 'confirmed', updated_at = ?1, status_changed_at = ?1
           WHERE id = (SELECT id FROM registration WHERE event_id = ?2 AND status = 'waitlist' ORDER BY rank, created_at LIMIT 1)
             AND (SELECT COUNT(*) FROM registration WHERE event_id = ?2 AND status = 'confirmed') < ?3`,
        )
        .bind(nowIso, event.id, event.capacity),
    );
  }
  if (withMail) {
    stmts.push(enqueueForStatus(db, { eventId: event.id, status: "confirmed", template: "promoted", dedupePrefix: "promoted:", now: ctx.now, changedAt: ctx.now }));
  }
  stmts.push(
    db
      .prepare(
        `INSERT INTO audit_log (event_id, registration_id, action, actor, details, created_at)
         SELECT event_id, id, 'nachgerueckt', ?1, NULL, ?2 FROM registration WHERE event_id = ?3 AND status = 'confirmed' AND status_changed_at = ?2`,
      )
      .bind(actor, nowIso, event.id),
  );
  return { stmts, updates: slots };
}

function freeSlots(event: EventConfig, counts: Counts, confirmedDelta = 0): number {
  const free = event.capacity - (counts.confirmed + confirmedDelta);
  return Math.max(0, Math.min(free, counts.waitlist));
}

/** Summe der geänderten Zeilen der Nachrück-Anweisungen (die ersten `updates` ab `offset`). */
function promotedCount(results: D1Result[], updates: number, offset: number): number {
  let n = 0;
  for (let i = offset; i < offset + updates && i < results.length; i++) n += results[i]?.meta.changes ?? 0;
  return n;
}

/* ───────────────────────── Öffentlich ───────────────────────── */

export async function publicStatus(ctx: Ctx, event: EventConfig) {
  const [{ phase }, counts] = await Promise.all([phaseNow(ctx, event), countByStatus(ctx, event.id)]);
  return {
    ok: true,
    id: event.id,
    name: event.name,
    mode: event.mode,
    capacity: event.capacity,
    phase,
    open: phase === "registration",
    registrationClosesAt: event.registrationClosesAt,
    registrations: counts.registered + counts.confirmed + counts.waitlist,
    confirmed: counts.confirmed,
    waitlist: counts.waitlist,
    free: Math.max(0, event.capacity - counts.confirmed),
  };
}

export async function register(ctx: Ctx, event: EventConfig, body: Record<string, unknown>) {
  if (typeof body.invitation === "string" && body.invitation.trim() !== "") return registerWithInvitation(ctx, event, body, body.invitation.trim());
  const { phase } = await phaseNow(ctx, event);
  if (phase === "upcoming") throw new AppError(409, "Die Anmeldung ist noch nicht offen.");
  if (phase !== "registration") {
    throw new AppError(409, `Die Anmeldung ist geschlossen. Fragen? Schreib ${event.texts.contact}.`);
  }
  const input = validateRegistration(body);
  const db = ctx.env.DB;

  const existing = await db
    .prepare(`SELECT id FROM registration WHERE event_id = ?1 AND email = ?2 AND status NOT IN ('cancelled', 'excluded')`)
    .bind(event.id, input.email)
    .first<{ id: string }>();
  if (existing) throw new AppError(409, DUPLICATE_MESSAGE);

  const id = newId();
  const nowIso = iso(ctx.now);
  // Modus lottery: alle kommen in den Lostopf. Modus first_come: Platz, solange frei, sonst Warteliste.
  const insert = db
    .prepare(
      `INSERT INTO registration (id, event_id, status, first_name, last_name, email, phone, gender, level, note, photo_consent,
                                 extra, seeded, rank, cancel_token, admin_note, created_at, updated_at, status_changed_at)
       SELECT ?1, ?2,
              CASE WHEN ?13 = 'lottery' THEN 'registered'
                   WHEN (SELECT COUNT(*) FROM registration WHERE event_id = ?2 AND status = 'confirmed') < ?14 THEN 'confirmed'
                   ELSE 'waitlist' END,
              ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '{}', 0,
              CASE WHEN ?13 = 'lottery' THEN NULL ELSE (SELECT COALESCE(MAX(rank), 0) + 1 FROM registration WHERE event_id = ?2) END,
              ?11, NULL, ?12, ?12, ?12`,
    )
    .bind(
      id,
      event.id,
      input.firstName,
      input.lastName,
      input.email,
      input.phone,
      input.gender,
      input.level,
      input.note || null,
      input.photoConsent ? 1 : 0,
      randomToken(),
      nowIso,
      event.mode,
      event.capacity,
    );
  const mail = enqueueForRegistration(db, {
    registrationId: id,
    template: event.mode === "lottery" ? "received" : "by_status",
    dedupeKey: `registered:${id}`,
    now: ctx.now,
  });
  try {
    await db.batch([insert, mail, audit(ctx, { eventId: event.id, registrationId: id, action: "angemeldet", actor: "teilnehmer:in" })]);
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(409, DUPLICATE_MESSAGE);
    throw err;
  }

  const row = await db.prepare(`SELECT status, rank FROM registration WHERE id = ?1`).bind(id).first<{ status: RegistrationStatus; rank: number | null }>();
  dispatch(ctx);
  return {
    ok: true,
    status: row?.status ?? "registered",
    position: row?.status === "waitlist" ? await waitlistPosition(ctx, event.id, row.rank) : null,
    firstName: input.firstName,
  };
}

/* ───────────────────────── Einladungen ───────────────────────── */

interface InvitationRow {
  id: string;
  event_id: string;
  token: string;
  label: string | null;
  status: InvitationStatus;
  expires_at: string;
  registration_id: string | null;
  created_by: string;
  created_at: string;
  used_at: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
}

const INVITATION_UNKNOWN = "Diese Einladung haben wir nicht gefunden. Prüf den Link oder frag beim Organisationsteam nach.";

/** Prüft eine Einladung für die Anmeldeseite. Wirft eine verständliche Meldung, wenn sie nicht (mehr) gilt. */
export async function lookupInvitation(ctx: Ctx, token: unknown) {
  if (!looksLikeToken(token)) throw new AppError(404, INVITATION_UNKNOWN);
  const inv = await ctx.env.DB.prepare(`SELECT * FROM invitation WHERE token = ?1`).bind(token).first<InvitationRow>();
  const event = inv ? findEvent(ctx.env, inv.event_id) : undefined;
  if (!inv || !event) throw new AppError(404, INVITATION_UNKNOWN);
  const state = invitationState(inv, ctx.now);
  const contact = `Schreib ${event.texts.contact}.`;
  if (state === "used") throw new AppError(410, `Diese Einladung wurde schon für eine Anmeldung genutzt. Fragen? ${contact}`);
  if (state === "revoked") throw new AppError(410, `Diese Einladung gilt nicht mehr. Fragen? ${contact}`);
  if (state === "expired") throw new AppError(410, `Diese Einladung ist am ${formatBerlin(inv.expires_at)} abgelaufen. Fragen? ${contact}`);
  const [{ phase }, counts] = await Promise.all([phaseNow(ctx, event), countByStatus(ctx, event.id)]);
  const placement = invitationPlacement(event, phase);
  return {
    ok: true,
    eventId: event.id,
    eventName: event.name,
    date: event.texts.date,
    expiresAt: inv.expires_at,
    placement,
    free: Math.max(0, event.capacity - counts.confirmed),
  };
}

/**
 * Anmeldung über eine persönliche Einladung: auch nach Anmeldeschluss, genau einmal je Einladung.
 * Platz wie in invitationPlacement beschrieben. Einlösen und Anmelden laufen in einem Batch: Die
 * Anmeldung entsteht nur, wenn die Einladung in diesem Moment noch offen ist.
 */
async function registerWithInvitation(ctx: Ctx, event: EventConfig, body: Record<string, unknown>, token: string) {
  const db = ctx.env.DB;
  const check = await lookupInvitation(ctx, token);
  if (check.eventId !== event.id) throw new AppError(404, INVITATION_UNKNOWN);
  if (check.placement === "blocked") {
    throw new AppError(409, `Die Plätze sind gerade ausgelost, das Ergebnis ist aber noch nicht verschickt. Probier deinen Link später noch einmal. Fragen? Schreib ${event.texts.contact}.`);
  }
  const input = validateRegistration(body);
  const existing = await db
    .prepare(`SELECT id FROM registration WHERE event_id = ?1 AND email = ?2 AND status NOT IN ('cancelled', 'excluded')`)
    .bind(event.id, input.email)
    .first<{ id: string }>();
  if (existing) throw new AppError(409, DUPLICATE_MESSAGE);

  const id = newId();
  const nowIso = iso(ctx.now);
  const assign = check.placement === "assign" ? 1 : 0;
  const insert = db
    .prepare(
      `INSERT INTO registration (id, event_id, status, first_name, last_name, email, phone, gender, level, note, photo_consent,
                                 extra, seeded, rank, cancel_token, admin_note, created_at, updated_at, status_changed_at)
       SELECT ?1, ?2,
              CASE WHEN ?13 = 0 THEN 'registered'
                   WHEN (SELECT COUNT(*) FROM registration WHERE event_id = ?2 AND status = 'confirmed') < ?14 THEN 'confirmed'
                   ELSE 'waitlist' END,
              ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '{"invitation":true}',
              CASE WHEN ?13 = 0 THEN 1 ELSE 0 END,
              CASE WHEN ?13 = 0 THEN NULL ELSE (SELECT COALESCE(MAX(rank), 0) + 1 FROM registration WHERE event_id = ?2) END,
              ?11, NULL, ?12, ?12, ?12
       WHERE EXISTS (SELECT 1 FROM invitation WHERE token = ?15 AND event_id = ?2 AND status = 'open' AND expires_at >= ?12)`,
    )
    .bind(
      id,
      event.id,
      input.firstName,
      input.lastName,
      input.email,
      input.phone,
      input.gender,
      input.level,
      input.note || null,
      input.photoConsent ? 1 : 0,
      randomToken(),
      nowIso,
      assign,
      event.capacity,
      token,
    );
  const redeem = db
    .prepare(
      `UPDATE invitation SET status = 'used', registration_id = ?1, used_at = ?2
       WHERE token = ?3 AND status = 'open' AND EXISTS (SELECT 1 FROM registration WHERE id = ?1)`,
    )
    .bind(id, nowIso, token);
  const mail = enqueueForRegistration(db, {
    registrationId: id,
    template: assign ? "by_status" : "received",
    dedupeKey: `registered:${id}`,
    now: ctx.now,
  });
  const log = db
    .prepare(
      `INSERT INTO audit_log (event_id, registration_id, action, actor, details, created_at)
       SELECT event_id, id, 'angemeldet-per-einladung', 'teilnehmer:in', json_object('status', status), ?2 FROM registration WHERE id = ?1`,
    )
    .bind(id, nowIso);
  try {
    await db.batch([insert, redeem, mail, log]);
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(409, DUPLICATE_MESSAGE);
    throw err;
  }

  const row = await db.prepare(`SELECT status, rank FROM registration WHERE id = ?1`).bind(id).first<{ status: RegistrationStatus; rank: number | null }>();
  if (!row) {
    // Zwischen Prüfung und Batch eingelöst, zurückgezogen oder abgelaufen: genaue Meldung von lookupInvitation
    await lookupInvitation(ctx, token);
    throw new AppError(410, "Diese Einladung gilt nicht mehr.");
  }
  dispatch(ctx);
  return {
    ok: true,
    status: row.status,
    position: row.status === "waitlist" ? await waitlistPosition(ctx, event.id, row.rank) : null,
    firstName: input.firstName,
    invitation: true,
  };
}

export async function listInvitations(ctx: Ctx, event: EventConfig) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT i.*, r.first_name, r.last_name, r.status AS registration_status
     FROM invitation i LEFT JOIN registration r ON r.id = i.registration_id
     WHERE i.event_id = ?1 ORDER BY i.created_at DESC`,
  )
    .bind(event.id)
    .all<InvitationRow & { first_name: string | null; last_name: string | null; registration_status: RegistrationStatus | null }>();
  return results.map((i) => ({
    id: i.id,
    label: i.label,
    state: invitationState(i, ctx.now),
    url: invitationUrl(ctx.env.PUBLIC_URL, event, i.token),
    expiresAt: i.expires_at,
    createdAt: i.created_at,
    createdBy: i.created_by,
    usedAt: i.used_at,
    usedBy: i.first_name ? `${i.first_name} ${i.last_name ?? ""}`.trim() : null,
    registrationStatus: i.registration_status,
    revokedAt: i.revoked_at,
    revokedBy: i.revoked_by,
  }));
}

export async function createInvitation(ctx: Ctx, event: EventConfig, actor: string, label: unknown) {
  const expiresAt = invitationExpiry(event);
  if (ctx.now > new Date(expiresAt)) {
    throw new AppError(409, `Die Abmeldefrist (${formatBerlin(expiresAt)}) ist vorbei. Nachmeldungen trägst du jetzt direkt in der Turnier-App ein.`);
  }
  const text = typeof label === "string" ? label.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80) : "";
  const id = newId();
  const token = randomToken();
  const nowIso = iso(ctx.now);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(
      `INSERT INTO invitation (id, event_id, token, label, status, expires_at, created_by, created_at) VALUES (?1, ?2, ?3, ?4, 'open', ?5, ?6, ?7)`,
    ).bind(id, event.id, token, text || null, expiresAt, actor, nowIso),
    audit(ctx, { eventId: event.id, action: "einladung-erstellt", actor, details: { invitationId: id, label: text || null } }),
  ]);
  return { ok: true, id, url: invitationUrl(ctx.env.PUBLIC_URL, event, token), expiresAt, label: text || null };
}

export async function revokeInvitation(ctx: Ctx, event: EventConfig, invitationId: string, actor: string) {
  const nowIso = iso(ctx.now);
  const res = await ctx.env.DB.batch([
    ctx.env.DB.prepare(`UPDATE invitation SET status = 'revoked', revoked_by = ?1, revoked_at = ?2 WHERE id = ?3 AND event_id = ?4 AND status = 'open'`).bind(
      actor,
      nowIso,
      invitationId,
      event.id,
    ),
    audit(ctx, { eventId: event.id, action: "einladung-zurueckgezogen", actor, details: { invitationId } }),
  ]);
  if (!res[0]?.meta.changes) throw new AppError(409, "Diese Einladung ist schon eingelöst oder zurückgezogen.");
  return { ok: true };
}

async function findByToken(ctx: Ctx, token: unknown): Promise<{ reg: RegistrationRow; event: EventConfig }> {
  const t = typeof token === "string" ? token.trim() : "";
  const notFound = new AppError(404, "Diese Anmeldung haben wir nicht gefunden. Prüf den Link aus deiner Mail.");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) throw notFound;
  const reg = await ctx.env.DB.prepare(`SELECT * FROM registration WHERE cancel_token = ?1`).bind(t).first<RegistrationRow>();
  if (!reg) throw notFound;
  const event = findEvent(ctx.env, reg.event_id);
  if (!event) throw notFound;
  return { reg, event };
}

/** Für die Abmeldeseite: Was steht an, darf die Person sich (noch) abmelden? */
export async function lookupByToken(ctx: Ctx, token: unknown) {
  const { reg, event } = await findByToken(ctx, token);
  const active = (ACTIVE_STATUSES as readonly string[]).includes(reg.status);
  const open = cancellationOpen(event, ctx.now);
  return {
    ok: true,
    event: { name: event.name, date: event.texts.date, pagePath: event.pagePath },
    firstName: reg.first_name,
    status: active ? reg.status : "cancelled",
    canCancel: active && open,
    message: active && !open ? `Die Abmeldefrist ist vorbei. Sag bitte direkt ${event.texts.contact} Bescheid, damit jemand nachrücken kann.` : null,
  };
}

export async function cancelByToken(ctx: Ctx, token: unknown) {
  const { reg, event } = await findByToken(ctx, token);
  if (!(ACTIVE_STATUSES as readonly string[]).includes(reg.status)) {
    return { ok: true, already: true, text: "Du bist bereits abgemeldet." };
  }
  if (!cancellationOpen(event, ctx.now)) {
    throw new AppError(409, `Die Abmeldefrist ist vorbei. Sag bitte direkt ${event.texts.contact} Bescheid, damit jemand nachrücken kann.`);
  }
  await changeToInactive(ctx, event, reg, "teilnehmer:in", "cancelled", true);
  return {
    ok: true,
    already: false,
    text:
      reg.status === "confirmed"
        ? "Du bist abgemeldet. Danke, dass du Bescheid gesagt hast. So kann jemand von der Warteliste nachrücken."
        : "Du bist abgemeldet. Danke, dass du Bescheid gesagt hast.",
  };
}

/** Abmelden oder ausschließen. Wird dabei ein Platz frei und laufen die Plätze live, rückt jemand nach. */
async function changeToInactive(
  ctx: Ctx,
  event: EventConfig,
  reg: RegistrationRow,
  actor: string,
  newStatus: "cancelled" | "excluded",
  withMail: boolean,
): Promise<{ promoted: number }> {
  const db = ctx.env.DB;
  const nowIso = iso(ctx.now);
  const [{ phase }, counts] = await Promise.all([phaseNow(ctx, event), countByStatus(ctx, event.id)]);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`UPDATE registration SET status = ?1, updated_at = ?2, status_changed_at = ?2 WHERE id = ?3 AND status = ?4`)
      .bind(newStatus, nowIso, reg.id, reg.status),
    audit(ctx, {
      eventId: event.id,
      registrationId: reg.id,
      action: newStatus === "cancelled" ? "abgemeldet" : "ausgeschlossen",
      actor,
      details: { vorher: reg.status },
      onlyIfStatus: newStatus,
    }),
  ];
  if (withMail) {
    stmts.push(enqueueForRegistration(db, { registrationId: reg.id, template: "cancelled", dedupeKey: `cancelled:${reg.id}:${nowIso}`, now: ctx.now }));
  }
  const offset = stmts.length;
  const promote =
    reg.status === "confirmed" && assignmentActive(event, phase)
      ? promoteStatements(ctx, event, freeSlots(event, counts, -1), actor === "teilnehmer:in" ? "system" : actor, true)
      : { stmts: [], updates: 0 };
  stmts.push(...promote.stmts);
  const results = await db.batch(stmts);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    throw new AppError(409, "Die Anmeldung wurde gerade geändert. Lade die Seite neu und versuch es noch einmal.");
  }
  dispatch(ctx);
  return { promoted: promotedCount(results, promote.updates, offset) };
}

/* ───────────────────────── Admin ───────────────────────── */

export async function eventSummary(ctx: Ctx, event: EventConfig) {
  const [{ state, phase }, counts] = await Promise.all([phaseNow(ctx, event), countByStatus(ctx, event.id)]);
  return {
    id: event.id,
    name: event.name,
    mode: event.mode,
    capacity: event.capacity,
    date: event.texts.date,
    pagePath: event.pagePath,
    registrationOpensAt: event.registrationOpensAt ?? null,
    registrationClosesAt: event.registrationClosesAt,
    cancellationDeadline: event.cancellationDeadline,
    phase,
    state,
    counts,
  };
}

export async function adminDetail(ctx: Ctx, event: EventConfig) {
  const db = ctx.env.DB;
  const [summary, regs, mails, failed] = await Promise.all([
    eventSummary(ctx, event),
    db
      .prepare(
        `SELECT id, status, first_name, last_name, email, phone, gender, level, note, photo_consent, seeded, rank, admin_note,
                created_at, status_changed_at
         FROM registration WHERE event_id = ?1
         ORDER BY CASE status WHEN 'confirmed' THEN 0 WHEN 'registered' THEN 1 WHEN 'waitlist' THEN 2 WHEN 'cancelled' THEN 3 ELSE 4 END,
                  seeded DESC, rank, created_at`,
      )
      .bind(event.id)
      .all<Omit<RegistrationRow, "cancel_token" | "extra" | "updated_at" | "event_id">>(),
    db.prepare(`SELECT status, COUNT(*) AS n FROM mail_outbox WHERE event_id = ?1 GROUP BY status`).bind(event.id).all<{ status: string; n: number }>(),
    db
      .prepare(`SELECT id, template, recipient, attempts, last_error, created_at FROM mail_outbox WHERE event_id = ?1 AND status = 'failed' ORDER BY created_at DESC LIMIT 50`)
      .bind(event.id)
      .all(),
  ]);
  let position = 0;
  const registrations = regs.results.map((r) => ({
    ...r,
    seeded: r.seeded === 1,
    photo_consent: r.photo_consent === 1,
    waitlistPosition: r.status === "waitlist" ? ++position : null,
  }));
  const mailCounts: Record<string, number> = { pending: 0, sent: 0, skipped: 0, failed: 0 };
  for (const m of mails.results) mailCounts[m.status] = m.n;
  return { ok: true, event: summary, registrations, mails: mailCounts, failedMails: failed.results, invitations: await listInvitations(ctx, event) };
}

export type AdminAction = "seed" | "unseed" | "exclude" | "cancel" | "reinstate" | "confirm" | "note";

export async function adminAction(ctx: Ctx, event: EventConfig, registrationId: string, action: AdminAction, actor: string, note?: unknown) {
  const db = ctx.env.DB;
  const reg = await db
    .prepare(`SELECT * FROM registration WHERE id = ?1 AND event_id = ?2`)
    .bind(registrationId, event.id)
    .first<RegistrationRow>();
  if (!reg) throw new AppError(404, "Diese Anmeldung gibt es nicht.");
  const { phase } = await phaseNow(ctx, event);
  const nowIso = iso(ctx.now);
  const active = (ACTIVE_STATUSES as readonly string[]).includes(reg.status);

  switch (action) {
    case "seed":
    case "unseed": {
      if (event.mode !== "lottery" || reg.status !== "registered" || !["upcoming", "registration", "closed"].includes(phase)) {
        throw new AppError(409, "„Gesetzt“ geht nur vor der Losung und nur für Personen im Lostopf.");
      }
      await db.batch([
        db.prepare(`UPDATE registration SET seeded = ?1, updated_at = ?2 WHERE id = ?3 AND status = 'registered'`).bind(action === "seed" ? 1 : 0, nowIso, reg.id),
        audit(ctx, { eventId: event.id, registrationId: reg.id, action: action === "seed" ? "gesetzt" : "nicht-mehr-gesetzt", actor }),
      ]);
      return { ok: true };
    }
    case "exclude":
    case "cancel": {
      if (!active) throw new AppError(409, "Diese Person ist schon abgemeldet oder ausgeschlossen.");
      const r = await changeToInactive(ctx, event, reg, actor, action === "cancel" ? "cancelled" : "excluded", action === "cancel");
      return { ok: true, promoted: r.promoted };
    }
    case "reinstate": {
      if (active) throw new AppError(409, "Diese Person ist schon aktiv angemeldet.");
      const toPool = event.mode === "lottery" && ["upcoming", "registration", "closed"].includes(phase);
      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE registration SET status = ?1, seeded = 0, updated_at = ?2, status_changed_at = ?2,
                    rank = CASE WHEN ?1 = 'registered' THEN NULL ELSE (SELECT COALESCE(MAX(rank), 0) + 1 FROM registration WHERE event_id = ?4) END
             WHERE id = ?3 AND status IN ('cancelled', 'excluded')`,
          )
          .bind(toPool ? "registered" : "waitlist", nowIso, reg.id, event.id),
        audit(ctx, { eventId: event.id, registrationId: reg.id, action: "wieder-aufgenommen", actor, details: { nach: toPool ? "registered" : "waitlist" } }),
      ];
      try {
        await db.batch(stmts);
      } catch (err) {
        if (isUniqueViolation(err)) throw new AppError(409, "Mit dieser E-Mail-Adresse gibt es schon eine aktive Anmeldung.");
        throw err;
      }
      // Ist ein Platz frei (z. B. nach Absagen), rückt die Warteliste gleich nach.
      if (!toPool && assignmentActive(event, phase)) await fillFreeSpots(ctx, event, actor, true);
      return { ok: true };
    }
    case "confirm": {
      if (reg.status !== "waitlist" || !assignmentActive(event, phase)) {
        throw new AppError(409, "Bestätigen geht nur für Personen auf der Warteliste, nachdem das Ergebnis veröffentlicht ist. Vorher kannst du sie setzen.");
      }
      await db.batch([
        db
          .prepare(`UPDATE registration SET status = 'confirmed', updated_at = ?1, status_changed_at = ?1 WHERE id = ?2 AND status = 'waitlist'`)
          .bind(nowIso, reg.id),
        enqueueForRegistration(db, { registrationId: reg.id, template: "promoted", dedupeKey: `promoted:${reg.id}:${nowIso}`, now: ctx.now }),
        audit(ctx, { eventId: event.id, registrationId: reg.id, action: "bestaetigt-durch-admin", actor, onlyIfStatus: "confirmed" }),
      ]);
      dispatch(ctx);
      return { ok: true };
    }
    case "note": {
      const text = typeof note === "string" ? note.trim().slice(0, 500) : "";
      await db.prepare(`UPDATE registration SET admin_note = ?1, updated_at = ?2 WHERE id = ?3`).bind(text || null, nowIso, reg.id).run();
      return { ok: true };
    }
  }
}

/** Freie Plätze aus der Warteliste auffüllen (z. B. nach mehr Plätzen in der Konfiguration). */
export async function fillFreeSpots(ctx: Ctx, event: EventConfig, actor: string, withMail: boolean): Promise<number> {
  const { phase } = await phaseNow(ctx, event);
  if (!assignmentActive(event, phase)) {
    throw new AppError(409, "Auffüllen geht erst, wenn das Ergebnis veröffentlicht ist.");
  }
  const counts = await countByStatus(ctx, event.id);
  const promote = promoteStatements(ctx, event, freeSlots(event, counts), actor, withMail);
  if (promote.updates === 0) return 0;
  const results = await ctx.env.DB.batch(promote.stmts);
  if (withMail) dispatch(ctx);
  return promotedCount(results, promote.updates, 0);
}

export async function drawLottery(ctx: Ctx, event: EventConfig, actor: string) {
  if (event.mode !== "lottery") throw new AppError(400, "Dieses Event vergibt die Plätze nach Reihenfolge, nicht per Los.");
  const { phase } = await phaseNow(ctx, event);
  if (phase === "upcoming" || phase === "registration") {
    throw new AppError(409, `Die Anmeldung läuft noch bis ${formatBerlin(event.registrationClosesAt)}. Losen kannst du erst danach.`);
  }
  if (phase !== "closed") throw new AppError(409, "Es wurde schon gelost.");

  const db = ctx.env.DB;
  const { results: pool } = await db
    .prepare(`SELECT id, seeded, created_at FROM registration WHERE event_id = ?1 AND status = 'registered'`)
    .bind(event.id)
    .all<{ id: string; seeded: number; created_at: string }>();
  if (pool.length === 0) throw new AppError(409, "Es gibt keine Anmeldungen im Lostopf.");

  const result = draw(
    pool.map((p) => ({ id: p.id, seeded: p.seeded === 1, createdAt: p.created_at })),
    event.capacity,
  );
  const nowIso = iso(ctx.now);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO event_state (event_id, drawn_at, drawn_by, updated_at) VALUES (?1, ?2, ?3, ?2)
         ON CONFLICT (event_id) DO UPDATE SET drawn_at = excluded.drawn_at, drawn_by = excluded.drawn_by, updated_at = excluded.updated_at
         WHERE event_state.drawn_at IS NULL`,
      )
      .bind(event.id, nowIso, actor),
    ...result.map((r) =>
      db
        .prepare(`UPDATE registration SET status = ?1, rank = ?2, updated_at = ?3, status_changed_at = ?3 WHERE id = ?4 AND status = 'registered'`)
        .bind(r.status, r.rank, nowIso, r.id),
    ),
  ];
  const summary = {
    confirmed: result.filter((r) => r.status === "confirmed").length,
    waitlist: result.filter((r) => r.status === "waitlist").length,
    seeded: pool.filter((p) => p.seeded === 1).length,
  };
  stmts.push(audit(ctx, { eventId: event.id, action: "gelost", actor, details: summary }));
  const results = await db.batch(stmts);
  if ((results[0]?.meta.changes ?? 0) !== 1) throw new AppError(409, "Es wurde gerade schon gelost. Lade die Seite neu.");
  return { ok: true, ...summary };
}

export async function resetDraw(ctx: Ctx, event: EventConfig, actor: string) {
  const { phase } = await phaseNow(ctx, event);
  if (phase !== "drawn") throw new AppError(409, "Zurücksetzen geht nur nach der Losung und vor der Veröffentlichung.");
  const db = ctx.env.DB;
  const nowIso = iso(ctx.now);
  const results = await db.batch([
    db.prepare(`UPDATE event_state SET drawn_at = NULL, drawn_by = NULL, updated_at = ?1 WHERE event_id = ?2 AND published_at IS NULL`).bind(nowIso, event.id),
    db
      .prepare(`UPDATE registration SET status = 'registered', rank = NULL, updated_at = ?1, status_changed_at = ?1 WHERE event_id = ?2 AND status IN ('confirmed', 'waitlist')`)
      .bind(nowIso, event.id),
    audit(ctx, { eventId: event.id, action: "losung-zurueckgesetzt", actor }),
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) throw new AppError(409, "Das Ergebnis ist schon veröffentlicht.");
  return { ok: true };
}

export async function publishResult(ctx: Ctx, event: EventConfig, actor: string) {
  const { phase } = await phaseNow(ctx, event);
  if (phase !== "drawn") throw new AppError(409, phase === "published" ? "Das Ergebnis ist schon veröffentlicht." : "Lose zuerst.");
  const db = ctx.env.DB;
  const nowIso = iso(ctx.now);
  const counts = await countByStatus(ctx, event.id);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`UPDATE event_state SET published_at = ?1, published_by = ?2, updated_at = ?1 WHERE event_id = ?3 AND published_at IS NULL AND drawn_at IS NOT NULL`)
      .bind(nowIso, actor, event.id),
    // Hat nach der Losung jemand abgesagt, rückt die Warteliste vor dem Versand nach (ohne eigene Mail,
    // die Person bekommt gleich die Ergebnis-Mail „Du bist dabei“).
    ...promoteStatements(ctx, event, freeSlots(event, counts), actor, false).stmts,
    enqueueForStatus(db, { eventId: event.id, status: "confirmed", template: "result_confirmed", dedupePrefix: "result:", now: ctx.now }),
    enqueueForStatus(db, { eventId: event.id, status: "waitlist", template: "result_waitlist", dedupePrefix: "result:", now: ctx.now }),
    audit(ctx, { eventId: event.id, action: "veroeffentlicht", actor }),
  ];
  const results = await db.batch(stmts);
  if ((results[0]?.meta.changes ?? 0) !== 1) throw new AppError(409, "Das Ergebnis ist gerade schon veröffentlicht worden.");
  dispatch(ctx, 50);
  const after = await countByStatus(ctx, event.id);
  return { ok: true, confirmed: after.confirmed, waitlist: after.waitlist };
}

export async function queueTestMail(ctx: Ctx, event: EventConfig, actor: string) {
  if (!actor.includes("@")) throw new AppError(400, "Für die Testmail fehlt deine Adresse.");
  await enqueueDirect(ctx.env.DB, { eventId: event.id, template: "test", recipient: actor, dedupeKey: `test:${iso(ctx.now)}:${newId()}`, now: ctx.now }).run();
  dispatch(ctx, 5);
  return { ok: true, to: actor };
}

export async function retryFailedMails(ctx: Ctx, event: EventConfig, actor: string) {
  const nowIso = iso(ctx.now);
  const res = await ctx.env.DB.batch([
    ctx.env.DB.prepare(`UPDATE mail_outbox SET status = 'pending', attempts = 0, next_attempt_at = ?1, locked_until = NULL WHERE event_id = ?2 AND status = 'failed'`).bind(nowIso, event.id),
    audit(ctx, { eventId: event.id, action: "mails-erneut-senden", actor }),
  ]);
  dispatch(ctx, 50);
  return { ok: true, retried: res[0]?.meta.changes ?? 0 };
}

export async function exportRows(ctx: Ctx, event: EventConfig) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT status, seeded, rank, first_name, last_name, email, phone, gender, level, note, photo_consent, admin_note, created_at, status_changed_at
     FROM registration WHERE event_id = ?1
     ORDER BY CASE status WHEN 'confirmed' THEN 0 WHEN 'registered' THEN 1 WHEN 'waitlist' THEN 2 WHEN 'cancelled' THEN 3 ELSE 4 END, rank, created_at`,
  )
    .bind(event.id)
    .all<Record<string, string | number | null>>();
  return results;
}
