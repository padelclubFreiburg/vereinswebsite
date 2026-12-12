/**
 * Worker „pcf-events“: Anmeldungen für Vereins-Events des Padel Club Freiburg e.V.
 * Läuft auf www.padelclub-freiburg.de/api/events/* (alles andere liefert Cloudflare Pages aus).
 * Überblick, Betrieb und „Neues Event“: README.md
 */
import { DEV_EVENTS } from "./config/dev-events";
import { EVENTS, validateEvents } from "./config/events";
import type { Ctx, Env } from "./env";
import { errorResponse } from "./lib/http";
import { processOutbox } from "./mail/outbox";
import { RETENTION_CRON, runRetention } from "./retention";
import { route } from "./routes";

// RPC für die Turnier-App (Service Binding, siehe src/rpc.ts)
export { EventsRpc } from "./rpc";

// Fehler in der Event-Konfiguration fallen sofort auf (Tests und erster Aufruf), nicht erst bei der Anmeldung.
const configProblems = validateEvents([...EVENTS, ...DEV_EVENTS]);

/** Lokal und in Tests lässt sich die Uhr per Header verstellen (Anmeldeschluss, Fristen). Nie in production. */
function clock(request: Request, env: Env): Date {
  const override = env.ENVIRONMENT !== "production" ? request.headers.get("X-Test-Now") : null;
  if (override && !Number.isNaN(Date.parse(override))) return new Date(override);
  return new Date();
}

export default {
  async fetch(request, env, executionCtx): Promise<Response> {
    if (configProblems.length > 0) {
      console.error("Event-Konfiguration fehlerhaft", configProblems);
      return errorResponse(new Error(configProblems.join("; ")));
    }
    const ctx: Ctx = { env, now: clock(request, env), waitUntil: (p) => executionCtx.waitUntil(p) };
    try {
      return await route(request, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  },

  async scheduled(controller, env, executionCtx): Promise<void> {
    if (controller.cron === RETENTION_CRON) {
      executionCtx.waitUntil(
        runRetention(env, new Date()).then((r) =>
          console.log(`Speicherfristen: ${r.registrations} Anmeldungen, ${r.auditEntries} Protokolleinträge, ${r.mails} Mails, ${r.eventStates} Event-Zustände, ${r.invitations} Einladungen gelöscht`),
        ),
      );
      return;
    }
    executionCtx.waitUntil(
      processOutbox(env, new Date(), 100).then((r) => {
        if (r.sent || r.failed || r.retry) console.log(`Outbox: ${r.sent} gesendet, ${r.retry} später erneut, ${r.failed} fehlgeschlagen`);
      }),
    );
  },
} satisfies ExportedHandler<Env>;
