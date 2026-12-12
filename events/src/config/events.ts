import type { Env } from "../env";
import type { EventConfig } from "./types";
import { DEV_EVENTS } from "./dev-events";
import { winterAmericano2026 } from "./winter-americano-2026";

/** Alle Events. Neue Events hier eintragen (README.md, „Neues Event“). */
export const EVENTS: readonly EventConfig[] = [winterAmericano2026];

/** Lokal und in Tests kommen die Test-Events dazu, in production nie. */
export function eventsFor(env: Pick<Env, "ENVIRONMENT">): readonly EventConfig[] {
  return env.ENVIRONMENT === "production" ? EVENTS : [...EVENTS, ...DEV_EVENTS];
}

/** Diese ids sind Pfade der API und dürfen keine Event-id sein. */
const RESERVED_IDS = new Set(["admin", "health", "registration", "cancel", "invitation"]);

export function validateEvents(events: readonly EventConfig[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const e of events) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.id)) problems.push(`${e.id}: id nur aus Kleinbuchstaben, Ziffern und Bindestrichen`);
    if (RESERVED_IDS.has(e.id)) problems.push(`${e.id}: id ist reserviert`);
    if (seen.has(e.id)) problems.push(`${e.id}: id doppelt`);
    seen.add(e.id);
    if (!Number.isInteger(e.capacity) || e.capacity < 1) problems.push(`${e.id}: capacity muss eine positive ganze Zahl sein`);
    for (const [key, value] of [
      ["registrationOpensAt", e.registrationOpensAt],
      ["registrationClosesAt", e.registrationClosesAt],
      ["cancellationDeadline", e.cancellationDeadline],
    ] as const) {
      if (value === undefined && key === "registrationOpensAt") continue;
      if (!value || !/[+-]\d{2}:\d{2}$|Z$/.test(value) || Number.isNaN(Date.parse(value))) {
        problems.push(`${e.id}: ${key} braucht eine ISO-Zeit mit Zeitzone, z. B. 2026-12-11T23:59:59+01:00`);
      }
    }
    if (e.mode === "lottery" && !e.texts.resultDate) problems.push(`${e.id}: texts.resultDate fehlt (Modus lottery)`);
  }
  return problems;
}

export function findEvent(env: Pick<Env, "ENVIRONMENT">, id: string): EventConfig | undefined {
  return eventsFor(env).find((e) => e.id === id);
}
