/**
 * Routen unter /api/events (siehe README.md, „API“).
 *
 * Öffentlich:
 *   GET  /api/events/health
 *   GET  /api/events/:id/status
 *   POST /api/events/:id/register
 *   GET  /api/events/registration?t=…      (Abmeldeseite: Was steht an?)
 *   POST /api/events/cancel                 { token }
 *   GET  /api/events/invitation?t=…        (Anmeldeseite: Gilt die Einladung?)
 *   POST /api/events/:id/register           mit { invitation } auch nach Anmeldeschluss (README.md, „Einladungen“)
 *
 * Admin (Cloudflare Access):
 *   GET  /api/events/admin/events
 *   GET  /api/events/admin/events/:id
 *   POST /api/events/admin/events/:id/registrations/:rid   { action, note? }
 *   POST /api/events/admin/events/:id/draw | reset-draw | publish | fill | test-mail | retry-mails
 *   GET  /api/events/admin/events/:id/export.csv
 *   POST /api/events/admin/events/:id/invitations                 { label? }
 *   POST /api/events/admin/events/:id/invitations/:iid/revoke
 */
import { eventsFor, findEvent } from "./config/events";
import type { EventConfig } from "./config/types";
import { requireAdmin } from "./admin/access";
import type { Ctx } from "./env";
import { toCsv } from "./lib/csv";
import { AppError } from "./lib/errors";
import { assertSameOrigin, clientIp, json, readJson, text } from "./lib/http";
import { isBot } from "./domain/validate";
import {
  adminAction,
  adminDetail,
  cancelByToken,
  createInvitation,
  drawLottery,
  eventSummary,
  exportRows,
  fillFreeSpots,
  lookupByToken,
  lookupInvitation,
  publicStatus,
  publishResult,
  queueTestMail,
  register,
  resetDraw,
  retryFailedMails,
  revokeInvitation,
  type AdminAction,
} from "./registrations";

const ADMIN_ACTIONS: readonly AdminAction[] = ["seed", "unseed", "exclude", "cancel", "reinstate", "confirm", "note"];

function eventOr404(ctx: Ctx, id: string): EventConfig {
  const event = findEvent(ctx.env, id);
  if (!event) throw new AppError(404, "Dieses Event gibt es nicht.");
  return event;
}

export async function route(request: Request, ctx: Ctx): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;
  const parts = path.split("/").filter(Boolean); // ["api", "events", ...]
  if (parts[0] !== "api" || parts[1] !== "events") throw new AppError(404, "Nicht gefunden.");
  const rest = parts.slice(2);

  if (method !== "GET" && method !== "HEAD" && method !== "POST") throw new AppError(405, "Methode nicht erlaubt.");
  if (method === "POST") assertSameOrigin(request, ctx.env);

  // ── Admin ──
  if (rest[0] === "admin") {
    const actor = await requireAdmin(request, ctx.env, ctx.now);
    const [, a1, a2, a3, a4] = rest;

    if (a1 === "events" && !a2 && method === "GET") {
      return json({ ok: true, actor, events: await Promise.all(eventsFor(ctx.env).map((e) => eventSummary(ctx, e))) });
    }
    if (a1 === "events" && a2) {
      const event = eventOr404(ctx, a2);
      if (!a3 && method === "GET") return json({ ...(await adminDetail(ctx, event)), actor });
      if (a3 === "export.csv" && method === "GET") {
        const csv = toCsv(await exportRows(ctx, event));
        return text(csv, "text/csv; charset=utf-8", { "Content-Disposition": `attachment; filename="${event.id}-anmeldungen.csv"` });
      }
      if (a3 === "invitations" && method === "POST") {
        if (!a4) {
          const body = await readJson(request);
          return json(await createInvitation(ctx, event, actor, body.label));
        }
        if (rest[5] === "revoke") return json(await revokeInvitation(ctx, event, a4, actor));
      }
      if (a3 === "registrations" && a4 && method === "POST") {
        const body = await readJson(request);
        const action = body.action as AdminAction;
        if (!ADMIN_ACTIONS.includes(action)) throw new AppError(400, "Unbekannte Aktion.");
        return json(await adminAction(ctx, event, a4, action, actor, body.note));
      }
      if (method === "POST" && !a4) {
        switch (a3) {
          case "draw":
            return json(await drawLottery(ctx, event, actor));
          case "reset-draw":
            return json(await resetDraw(ctx, event, actor));
          case "publish":
            return json(await publishResult(ctx, event, actor));
          case "fill":
            return json({ ok: true, promoted: await fillFreeSpots(ctx, event, actor, true) });
          case "test-mail":
            return json(await queueTestMail(ctx, event, actor));
          case "retry-mails":
            return json(await retryFailedMails(ctx, event, actor));
        }
      }
    }
    throw new AppError(404, "Nicht gefunden.");
  }

  // ── Öffentlich ──
  if (rest[0] === "health" && rest.length === 1 && method === "GET") {
    return json({ ok: true, version: ctx.env.APP_VERSION ?? "dev", events: eventsFor(ctx.env).map((e) => e.id) });
  }
  if (rest[0] === "registration" && rest.length === 1 && method === "GET") {
    return json(await lookupByToken(ctx, url.searchParams.get("t")));
  }
  if (rest[0] === "invitation" && rest.length === 1 && method === "GET") {
    return json(await lookupInvitation(ctx, url.searchParams.get("t")));
  }
  if (rest[0] === "cancel" && rest.length === 1 && method === "POST") {
    const body = await readJson(request);
    return json(await cancelByToken(ctx, body.token));
  }
  if (rest.length === 2 && rest[0]) {
    const event = eventOr404(ctx, rest[0]);
    if (rest[1] === "status" && method === "GET") return json(await publicStatus(ctx, event));
    if (rest[1] === "register" && method === "POST") {
      const limiter = ctx.env.REGISTER_LIMITER;
      if (limiter && !(await limiter.limit({ key: `register:${clientIp(request)}` })).success) {
        throw new AppError(429, "Gerade kommen sehr viele Anmeldungen von deinem Anschluss. Versuch es in einer Minute noch einmal.");
      }
      const body = await readJson(request);
      if (isBot(body)) {
        // Bots bekommen eine normale Antwort, damit sie nicht weiter probieren. Gespeichert wird nichts.
        return json({ ok: true, status: event.mode === "lottery" ? "registered" : "confirmed", position: null, firstName: "" });
      }
      return json(await register(ctx, event, body));
    }
  }
  throw new AppError(404, "Nicht gefunden.");
}
