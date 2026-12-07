/**
 * Mail-Vorlagen in Du-Form, Farben nach CI-Guide (Anthrazit, Lavendel Dark, Lavendel Tint).
 * Jede Vorlage gibt HTML und Text zurück. Formulierungen ohne Artikel vor dem Event-Namen,
 * damit sie für jedes Event passen; der Name steht im Betreff und im Kasten mit den Eckdaten.
 */
import type { EventConfig } from "../config/types";
import type { RegistrationStatus } from "../domain/phase";
import { cancellationOpen } from "../domain/phase";
import { formatBerlin, yearBerlin } from "../lib/time";

export type Template =
  | "received"
  | "confirmed"
  | "waitlist"
  | "result_confirmed"
  | "result_waitlist"
  | "promoted"
  | "cancelled"
  | "test";

/** Status, den die Anmeldung beim Versand haben muss. Passt er nicht, wird die Mail übersprungen. */
export const EXPECTED_STATUS: Record<Template, RegistrationStatus | null> = {
  received: "registered",
  confirmed: "confirmed",
  waitlist: "waitlist",
  result_confirmed: "confirmed",
  result_waitlist: "waitlist",
  promoted: "confirmed",
  cancelled: "cancelled",
  test: null,
};

export interface MailContext {
  event: EventConfig;
  publicUrl: string;
  now: Date;
  firstName?: string;
  cancelToken?: string;
  waitlistPosition?: number | null;
}

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

type Block =
  | { kind: "p"; text: string; bold?: string }
  | { kind: "facts" }
  | { kind: "link"; before: string; label: string; url: string };

const C = {
  text: "#1f1f1f",
  muted: "#55505c",
  link: "#6f42a8",
  tint: "#f6f0fc",
  border: "#d6d1db",
};

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cancelUrl(ctx: MailContext): string {
  return `${ctx.publicUrl.replace(/\/$/, "")}/abmelden?t=${encodeURIComponent(ctx.cancelToken ?? "")}`;
}

/** Hinweis zur Abmeldung: vor der Frist mit Link, danach mit Kontakt. */
function cancelBlock(ctx: MailContext, kind: "place" | "waitlist" | "pool"): Block {
  if (!cancellationOpen(ctx.event, ctx.now)) {
    return { kind: "p", text: `Falls du doch nicht kannst, sag bitte sofort ${ctx.event.texts.contact} Bescheid.` };
  }
  const frist = formatBerlin(ctx.event.cancellationDeadline);
  if (kind === "waitlist") {
    return { kind: "link", before: "Du willst nicht mehr warten?", label: "Nimm dich von der Warteliste", url: cancelUrl(ctx) };
  }
  if (kind === "pool") {
    return { kind: "link", before: "Doch keine Zeit?", label: "Nimm dich aus dem Lostopf", url: cancelUrl(ctx) };
  }
  return {
    kind: "link",
    before: `Falls du doch nicht kannst, melde dich bitte bis ${frist} ab, damit jemand von der Warteliste nachrücken kann.`,
    label: "Melde dich hier ab",
    url: cancelUrl(ctx),
  };
}

function placeBlocks(ctx: MailContext): Block[] {
  const t = ctx.event.texts;
  return [
    { kind: "facts" },
    { kind: "p", text: t.format },
    ...(t.bring ? [{ kind: "p" as const, text: `Bring bitte mit: ${t.bring}.` }] : []),
    cancelBlock(ctx, "place"),
  ];
}

function content(template: Template, ctx: MailContext): { subject: string; blocks: Block[] } {
  const e = ctx.event;
  const hallo: Block = { kind: "p", text: `Hallo ${ctx.firstName ?? ""},` };
  const pos = ctx.waitlistPosition ?? "?";
  switch (template) {
    case "received":
      return {
        subject: `Anmeldung eingegangen: ${e.name}`,
        blocks: [
          hallo,
          { kind: "p", text: "deine Anmeldung ist eingegangen. Du bist im Lostopf." },
          {
            kind: "p",
            text: `Die Anmeldung läuft bis ${formatBerlin(e.registrationClosesAt)}. ${capitalize(e.texts.resultDate ?? "")} losen wir die ${e.capacity} Plätze aus und schicken dir eine Mail, ob du dabei bist oder auf der Warteliste stehst. Wann du dich angemeldet hast, spielt keine Rolle.`,
          },
          { kind: "facts" },
          cancelBlock(ctx, "pool"),
        ],
      };
    case "confirmed":
      return {
        subject: `Du bist dabei: ${e.name}`,
        blocks: [hallo, { kind: "p", text: "du hast einen Platz. Wir freuen uns auf dich!" }, ...placeBlocks(ctx)],
      };
    case "result_confirmed":
      return {
        subject: `Du bist dabei: ${e.name}`,
        blocks: [
          hallo,
          { kind: "p", text: "die Losung ist durch, und du hast einen Platz. Wir freuen uns auf dich!" },
          ...placeBlocks(ctx),
        ],
      };
    case "waitlist":
      return {
        subject: `Warteliste: ${e.name} (Platz ${pos})`,
        blocks: [
          hallo,
          {
            kind: "p",
            text: `alle ${e.capacity} Plätze sind vergeben. Du stehst auf Platz ${pos} der Warteliste. Sagt jemand ab, rückst du automatisch nach und bekommst eine Mail.`,
          },
          { kind: "facts" },
          cancelBlock(ctx, "waitlist"),
        ],
      };
    case "result_waitlist":
      return {
        subject: `Warteliste: ${e.name} (Platz ${pos})`,
        blocks: [
          hallo,
          {
            kind: "p",
            text: `die Losung ist durch. Diesmal hat es nicht für einen festen Platz gereicht: Du stehst auf Platz ${pos} der Warteliste. Sagt jemand ab, rückst du automatisch nach und bekommst sofort eine Mail.`,
          },
          { kind: "facts" },
          cancelBlock(ctx, "waitlist"),
        ],
      };
    case "promoted":
      return {
        subject: `Du bist nachgerückt: ${e.name}`,
        blocks: [
          hallo,
          { kind: "p", text: "gute Nachrichten: Es ist ein Platz frei geworden, du bist jetzt fest dabei." },
          ...placeBlocks(ctx),
        ],
      };
    case "cancelled":
      return {
        subject: `Abmeldung bestätigt: ${e.name}`,
        blocks: [
          hallo,
          { kind: "p", text: "wir haben dich abgemeldet. Danke, dass du Bescheid gesagt hast." },
          { kind: "p", text: "Schade, dass es diesmal nicht klappt. Bis zum nächsten Mal!" },
        ],
      };
    case "test":
      return {
        subject: "Testmail: Event-Anmeldungen des Padel Club Freiburg e.V.",
        blocks: [
          { kind: "p", text: "Hallo," },
          { kind: "p", text: "diese Mail kommt vom Worker pcf-events. Wenn du sie liest, funktioniert der Mailversand." },
          { kind: "facts" },
        ],
      };
  }
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function factsLines(e: EventConfig): string[] {
  return [e.name, e.texts.date, e.texts.schedule, e.texts.location];
}

export function renderMail(template: Template, ctx: MailContext): RenderedMail {
  const { subject, blocks } = content(template, ctx);
  const year = yearBerlin(ctx.now);
  const p = `margin:0 0 16px;color:${C.text}`;

  const htmlBlocks = blocks
    .map((b) => {
      if (b.kind === "p") return `<p style="${p}">${esc(b.text)}</p>`;
      if (b.kind === "facts") {
        const [name, ...rest] = factsLines(ctx.event);
        return `<p style="margin:0 0 16px;padding:16px 24px;background:${C.tint};border-left:4px solid ${C.link};border-radius:4px;color:${C.text}"><b>${esc(name)}</b><br>${rest.map(esc).join("<br>")}</p>`;
      }
      return `<p style="${p}">${esc(b.before)}<br><a href="${esc(b.url)}" style="color:${C.link};font-weight:600">${esc(b.label)}</a></p>`;
    })
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:24px;background:#ffffff">
<div style="font-family:Inter,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:24px;color:${C.text};max-width:560px">
<p style="margin:0 0 24px;font-size:14px;line-height:20px;font-weight:600;color:${C.link}">Padel Club Freiburg e.V.</p>
${htmlBlocks}
<p style="${p}">Sportliche Grüße<br>Padel Club Freiburg e.V.</p>
<p style="margin:24px 0 0;padding-top:12px;border-top:1px solid ${C.border};font-size:14px;line-height:20px;color:${C.muted}">Fragen? Schreib ${esc(ctx.event.texts.contact)}.<br>© ${year} Padel Club Freiburg e.V.</p>
</div></body></html>`;

  const textBlocks = blocks.map((b) => {
    if (b.kind === "p") return b.text;
    if (b.kind === "facts") return factsLines(ctx.event).join("\n");
    return `${b.before}\n${b.label}: ${b.url}`;
  });
  const text = [
    ...textBlocks,
    "Sportliche Grüße\nPadel Club Freiburg e.V.",
    `--\nFragen? Schreib ${ctx.event.texts.contact}.\n© ${year} Padel Club Freiburg e.V.`,
  ].join("\n\n");

  return { subject, html, text };
}
