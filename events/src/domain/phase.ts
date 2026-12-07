import type { EventConfig } from "../config/types";

export type RegistrationStatus = "registered" | "confirmed" | "waitlist" | "cancelled" | "excluded";
export const ACTIVE_STATUSES: readonly RegistrationStatus[] = ["registered", "confirmed", "waitlist"];

export interface EventState {
  drawn_at: string | null;
  drawn_by: string | null;
  published_at: string | null;
  published_by: string | null;
}

/**
 * upcoming      Anmeldung noch nicht offen
 * registration  Anmeldung offen
 * closed        Anmeldeschluss vorbei (lottery: bereit zur Losung)
 * drawn         gelost, noch nicht veröffentlicht (nur lottery)
 * published     Ergebnis verschickt, Nachrücken aktiv (nur lottery)
 */
export type Phase = "upcoming" | "registration" | "closed" | "drawn" | "published";

export function phaseOf(event: EventConfig, state: EventState | null, now: Date): Phase {
  if (event.mode === "lottery") {
    if (state?.published_at) return "published";
    if (state?.drawn_at) return "drawn";
  }
  if (event.registrationOpensAt && now < new Date(event.registrationOpensAt)) return "upcoming";
  if (now <= new Date(event.registrationClosesAt)) return "registration";
  return "closed";
}

/** Werden Plätze gerade live vergeben? Dann rückt bei einer Absage sofort jemand nach. */
export function assignmentActive(event: EventConfig, phase: Phase): boolean {
  return event.mode === "first_come" ? phase !== "upcoming" : phase === "published";
}

export function cancellationOpen(event: EventConfig, now: Date): boolean {
  return now <= new Date(event.cancellationDeadline);
}
