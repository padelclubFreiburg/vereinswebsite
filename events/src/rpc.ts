/**
 * RPC-Schnittstelle für andere Worker im Vereinskonto (Service Binding, nicht öffentlich
 * erreichbar, ohne Token). Nutzer: Turnier-App „pcf-americano“ (Repo Americano-App), Binding
 * EVENTS mit entrypoint "EventsRpc". Nur lesen; geschrieben wird nur über die HTTP-API.
 */
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Ctx, Env } from "./env";
import { rpcListEvents, rpcListParticipants, type RpcEventInfo, type RpcParticipant } from "./rpc-data";

export class EventsRpc extends WorkerEntrypoint<Env> {
  private context(): Ctx {
    return { env: this.env, now: new Date(), waitUntil: (p) => this.ctx.waitUntil(p) };
  }

  /** Alle Events mit Zahl der Anmeldungen je Status */
  async listEvents(): Promise<RpcEventInfo[]> {
    return rpcListEvents(this.context());
  }

  /** Anmeldungen eines Events (alle Status), sortiert nach Rang */
  async listParticipants(eventId: string): Promise<RpcParticipant[]> {
    return rpcListParticipants(this.context(), eventId);
  }
}
