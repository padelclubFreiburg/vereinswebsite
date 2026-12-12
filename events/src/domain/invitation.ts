/**
 * Reine Regeln für Einladungen (README.md, „Einladungen“). Getestet in test/unit.test.ts.
 */
import type { EventConfig } from "../config/types";
import type { Phase } from "./phase";

export type InvitationStatus = "open" | "used" | "revoked";

/** Anzeige-Zustand: offen, eingelöst, zurückgezogen oder abgelaufen. */
export type InvitationState = InvitationStatus | "expired";

export function invitationState(inv: { status: InvitationStatus; expires_at: string }, now: Date): InvitationState {
  if (inv.status === "open" && now > new Date(inv.expires_at)) return "expired";
  return inv.status;
}

/**
 * Was eine Anmeldung über eine Einladung bewirkt:
 * - assign:  Platz sofort vergeben (Modus first_come oder Losung veröffentlicht): „dabei“, wenn frei, sonst Warteliste
 * - seed:    Losverfahren vor der Losung: kommt in den Lostopf und ist gesetzt (bekommt bei der Losung sicher einen Platz)
 * - blocked: gelost, aber noch nicht veröffentlicht: erst nach der Veröffentlichung einlösbar
 */
export type InvitationPlacement = "assign" | "seed" | "blocked";

export function invitationPlacement(event: Pick<EventConfig, "mode">, phase: Phase): InvitationPlacement {
  if (event.mode === "first_come") return "assign";
  if (phase === "published") return "assign";
  if (phase === "drawn") return "blocked";
  return "seed";
}

/** Einladungen laufen zur Abmeldefrist ab; danach plant das Organisationsteam fest. */
export function invitationExpiry(event: Pick<EventConfig, "cancellationDeadline">): string {
  return new Date(event.cancellationDeadline).toISOString();
}

export function invitationUrl(publicUrl: string, event: Pick<EventConfig, "pagePath">, token: string): string {
  return `${publicUrl.replace(/\/+$/, "")}${event.pagePath}?einladung=${encodeURIComponent(token)}`;
}

/** Erlaubte Form eines Einladungs-Tokens (wie die Abmelde-Tokens) */
export function looksLikeToken(t: unknown): t is string {
  return typeof t === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(t);
}
