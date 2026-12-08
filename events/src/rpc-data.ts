/**
 * Daten für die Turnier-App (Repo padelclubFreiburg/Americano-App), gelesen über die
 * RPC-Schnittstelle EventsRpc (src/rpc.ts). Nur was die Turnier-App braucht: keine E-Mail-
 * Adressen, keine Telefonnummern, keine Notizen, kein Abmelde-Token.
 * Der Vertrag steht spiegelgleich in Americano-App/src/shared/events.ts.
 */
import { eventsFor, findEvent } from "./config/events";
import type { RegistrationStatus } from "./domain/phase";
import type { Ctx } from "./env";
import { AppError } from "./lib/errors";
import { countByStatus } from "./registrations";

export interface RpcEventInfo {
  id: string;
  name: string;
  /** z. B. „Samstag, 19.12.2026“ */
  date: string;
  mode: "lottery" | "first_come";
  capacity: number;
  counts: Partial<Record<RegistrationStatus, number>>;
}

export interface RpcParticipant {
  registrationId: string;
  firstName: string;
  lastName: string;
  /** „Weiblich“, „Männlich“, „Divers“ oder null */
  gender: string | null;
  /** Playtomic-Level 0–7 */
  level: number | null;
  status: RegistrationStatus;
  /** Los- bzw. Anmeldereihenfolge (auch Platz auf der Warteliste) */
  rank: number | null;
  seeded: boolean;
}

interface ParticipantRow {
  id: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  level: number | null;
  status: RegistrationStatus;
  rank: number | null;
  seeded: number;
}

export function toParticipant(row: ParticipantRow): RpcParticipant {
  return {
    registrationId: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    gender: row.gender,
    level: row.level,
    status: row.status,
    rank: row.rank,
    seeded: row.seeded === 1,
  };
}

export async function rpcListEvents(ctx: Ctx): Promise<RpcEventInfo[]> {
  const out: RpcEventInfo[] = [];
  for (const e of eventsFor(ctx.env)) {
    out.push({ id: e.id, name: e.name, date: e.texts.date, mode: e.mode, capacity: e.capacity, counts: await countByStatus(ctx, e.id) });
  }
  return out;
}

export async function rpcListParticipants(ctx: Ctx, eventId: string): Promise<RpcParticipant[]> {
  if (typeof eventId !== "string" || !findEvent(ctx.env, eventId)) throw new AppError(404, "Dieses Event gibt es nicht.");
  const { results } = await ctx.env.DB.prepare(
    `SELECT id, first_name, last_name, gender, level, status, rank, seeded FROM registration
     WHERE event_id = ?1 ORDER BY CASE WHEN rank IS NULL THEN 1 ELSE 0 END, rank, created_at`,
  )
    .bind(eventId)
    .all<ParticipantRow>();
  return results.map(toParticipant);
}
