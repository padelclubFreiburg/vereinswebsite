import { afterEach, describe, expect, it, vi } from "vitest";
import { requireAdmin } from "../src/admin/access";
import { DEV_EVENTS } from "../src/config/dev-events";
import { EVENTS, eventsFor, validateEvents } from "../src/config/events";
import { winterAmericano2026 as wa } from "../src/config/winter-americano-2026";
import { draw } from "../src/domain/lottery";
import { assignmentActive, phaseOf } from "../src/domain/phase";
import { validateRegistration } from "../src/domain/validate";
import type { Env } from "../src/env";
import { toCsv } from "../src/lib/csv";
import { randomInt, randomToken, shuffle } from "../src/lib/crypto";
import { AppError } from "../src/lib/errors";
import { renderMail, type Template } from "../src/mail/templates";
import { retentionCutoffs } from "../src/retention";

describe("Konfiguration", () => {
  it("alle Events (auch Test-Events) sind gültig", () => {
    expect(validateEvents([...EVENTS, ...DEV_EVENTS])).toEqual([]);
  });
  it("Test-Events gibt es nur außerhalb von production", () => {
    expect(eventsFor({ ENVIRONMENT: "production" }).map((e) => e.id)).toEqual(["winter-americano-2026"]);
    expect(eventsFor({ ENVIRONMENT: "development" }).length).toBe(EVENTS.length + DEV_EVENTS.length);
  });
  it("erkennt Fehler", () => {
    const problems = validateEvents([{ ...wa, id: "admin", capacity: 0, registrationClosesAt: "2026-12-11 23:59" }]);
    expect(problems.join("\n")).toMatch(/reserviert/);
    expect(problems.join("\n")).toMatch(/capacity/);
    expect(problems.join("\n")).toMatch(/registrationClosesAt/);
  });
});

describe("Phasen", () => {
  const none = null;
  it("Winter-Americano: offen bis Fr 23:59, danach geschlossen", () => {
    expect(phaseOf(wa, none, new Date("2026-12-11T23:59:00+01:00"))).toBe("registration");
    expect(phaseOf(wa, none, new Date("2026-12-12T00:00:01+01:00"))).toBe("closed");
  });
  it("gelost und veröffentlicht haben Vorrang", () => {
    const now = new Date("2026-12-12T10:00:00+01:00");
    expect(phaseOf(wa, { drawn_at: "x", drawn_by: "a", published_at: null, published_by: null }, now)).toBe("drawn");
    expect(phaseOf(wa, { drawn_at: "x", drawn_by: "a", published_at: "y", published_by: "a" }, now)).toBe("published");
  });
  it("Nachrücken live: lottery erst nach Veröffentlichung, first_come immer", () => {
    expect(assignmentActive(wa, "drawn")).toBe(false);
    expect(assignmentActive(wa, "published")).toBe(true);
    expect(assignmentActive(DEV_EVENTS[0]!, "registration")).toBe(true);
  });
});

describe("Losung", () => {
  const entries = Array.from({ length: 10 }, (_, i) => ({
    id: `id${i}`,
    seeded: i === 7 || i === 3,
    createdAt: `2026-12-08T10:00:0${i}.000Z`,
  }));

  it("Gesetzte zuerst (nach Anmeldezeit), dann gemischt; Plätze und Warteliste mit Rang", () => {
    const result = draw(entries, 4, (items) => [...items].reverse());
    expect(result.map((r) => r.id)).toEqual(["id3", "id7", "id9", "id8", "id6", "id5", "id4", "id2", "id1", "id0"]);
    expect(result.filter((r) => r.status === "confirmed").map((r) => r.id)).toEqual(["id3", "id7", "id9", "id8"]);
    expect(result.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it("weniger Anmeldungen als Plätze: alle dabei", () => {
    expect(draw(entries.slice(0, 3), 36).every((r) => r.status === "confirmed")).toBe(true);
  });
  it("mehr Gesetzte als Plätze: verständlicher Fehler", () => {
    expect(() => draw(entries, 1)).toThrow(AppError);
    expect(() => draw(entries, 1)).toThrow(/2 Personen gesetzt/);
  });
  it("Ergebnis hängt nicht von der Reihenfolge aus der Datenbank ab", () => {
    const mix = <T,>(items: readonly T[]) => [...items];
    expect(draw(entries, 4, mix)).toEqual(draw([...entries].reverse(), 4, mix));
  });
  it("Mischen ist ungefähr gleichverteilt", () => {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 8000; i++) counts[shuffle([0, 1, 2, 3])[0]!]!++;
    for (const c of counts) expect(c).toBeGreaterThan(1700);
  });
  it("Zufallszahlen im Bereich, Tokens lang genug", () => {
    for (let i = 0; i < 1000; i++) expect(randomInt(7)).toBeLessThan(7);
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});

describe("Eingaben prüfen", () => {
  const ok = {
    firstName: " Erika ",
    lastName: "Muster",
    email: "Erika@Beispiel.DE",
    phone: "+49 171 1234567",
    gender: "Weiblich",
    level: "2,5",
    cancellationPromise: true,
    privacy: true,
  };
  it("normalisiert", () => {
    const v = validateRegistration(ok);
    expect(v).toMatchObject({ firstName: "Erika", email: "erika@beispiel.de", level: 2.5, photoConsent: false });
  });
  it.each([
    ["level", "7,5"],
    ["level", "abc"],
    ["level", ""],
    ["email", "erika.beispiel.de"],
    ["phone", "123"],
    ["gender", "x"],
  ])("lehnt %s = %j ab", (field, value) => {
    try {
      validateRegistration({ ...ok, [field]: value });
      throw new Error("kein Fehler");
    } catch (e) {
      expect((e as AppError).fields?.[field]).toBeTruthy();
    }
  });
  it("Pflicht-Häkchen", () => {
    expect(() => validateRegistration({ ...ok, privacy: "true" })).toThrow(AppError);
    expect(() => validateRegistration({ ...ok, cancellationPromise: false })).toThrow(AppError);
  });
  it("Level 0 und 7 sind erlaubt", () => {
    expect(validateRegistration({ ...ok, level: "0" }).level).toBe(0);
    expect(validateRegistration({ ...ok, level: 7 }).level).toBe(7);
  });
});

describe("CSV", () => {
  it("entschärft Formeln, Telefonnummern als Text, Semikolon und Anführungszeichen", () => {
    const csv = toCsv([
      { status: "confirmed", seeded: 1, rank: 1, first_name: "=HYPERLINK(1)", last_name: 'A "B"; C', phone: "+49 171 1", level: 2.5, photo_consent: 0 },
    ]);
    const line = csv.split("\r\n")[1]!;
    expect(line).toContain("Dabei;ja;1;'=HYPERLINK(1);");
    expect(line).toContain('"A ""B""; C"');
    expect(line).toContain('"=""+49 171 1"""');
    expect(line).toContain(";2,5;");
  });
});

describe("Mails", () => {
  const templates: Template[] = ["received", "confirmed", "waitlist", "result_confirmed", "result_waitlist", "promoted", "cancelled", "test"];
  const base = { event: wa, publicUrl: "https://www.padelclub-freiburg.de", firstName: "Erika <b>", cancelToken: "tok_123", waitlistPosition: 3 };

  it.each(templates)("%s: vollständig, escaped, ohne undefined", (t) => {
    const m = renderMail(t, { ...base, now: new Date("2026-12-12T10:00:00+01:00") });
    expect(m.subject).not.toMatch(/undefined|null/);
    expect(m.text).not.toMatch(/undefined|null|NaN/);
    expect(m.html).not.toContain("<b>,");
    if (t !== "test") expect(m.html).toContain("Erika &lt;b&gt;"); // die Testmail hat keine Anrede mit Namen
    expect(m.text).toContain("© 2026 Padel Club Freiburg e.V.");
  });
  it("Abmeldelink vor der Frist, Kontakt danach", () => {
    const before = renderMail("promoted", { ...base, now: new Date("2026-12-15T10:00:00+01:00") });
    expect(before.text).toContain("https://www.padelclub-freiburg.de/abmelden?t=tok_123");
    expect(before.text).toContain("Do., 17.12.2026, 23:59 Uhr");
    const after = renderMail("promoted", { ...base, now: new Date("2026-12-18T10:00:00+01:00") });
    expect(after.text).not.toContain("abmelden?t=");
    expect(after.text).toContain("Fabio oder Dino");
  });
  it("Warteliste nennt den Platz", () => {
    expect(renderMail("result_waitlist", { ...base, now: new Date() }).subject).toBe("Warteliste: Winter-Americano 2026 (Platz 3)");
  });
});

describe("Cloudflare Access", () => {
  const team = "padelclub.cloudflareaccess.com";
  const aud = "aud-123";
  const env = (over: Partial<Env> = {}): Env =>
    ({ ENVIRONMENT: "production", ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud, ...over }) as Env;
  const now = new Date("2026-12-12T10:00:00Z");
  const nowSec = Math.floor(now.getTime() / 1000);

  let keys: CryptoKeyPair;
  async function setup() {
    keys ??= (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const jwk = { ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "k1" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }))));
  }
  const b64 = (data: Uint8Array | string) =>
    btoa(typeof data === "string" ? data : String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function token(payload: Record<string, unknown>, kid = "k1") {
    const h = b64(JSON.stringify({ alg: "RS256", kid }));
    const p = b64(JSON.stringify(payload));
    const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(`${h}.${p}`)));
    return `${h}.${p}.${b64(sig)}`;
  }
  const req = (t?: string) => new Request("https://www.padelclub-freiburg.de/api/events/admin/events", { headers: t ? { "Cf-Access-Jwt-Assertion": t } : {} });
  const good = { aud: [aud], email: "Fabio@Example.org", exp: nowSec + 600, iss: `https://${team}` };

  afterEach(() => vi.unstubAllGlobals());

  it("gültiges Token: gibt die Adresse zurück", async () => {
    await setup();
    expect(await requireAdmin(req(await token(good)), env(), now)).toBe("fabio@example.org");
  });
  it("auch aus dem Cookie CF_Authorization", async () => {
    await setup();
    const r = new Request("https://x/", { headers: { Cookie: `a=b; CF_Authorization=${await token(good)}` } });
    expect(await requireAdmin(r, env(), now)).toBe("fabio@example.org");
  });
  it.each([
    ["falsche Audience", { ...good, aud: ["andere"] }],
    ["abgelaufen", { ...good, exp: nowSec - 3600 }],
    ["falscher Aussteller", { ...good, iss: "https://boese.cloudflareaccess.com" }],
    ["ohne Adresse", { ...good, email: undefined }],
  ])("abgelehnt: %s", async (_, payload) => {
    await setup();
    await expect(requireAdmin(req(await token(payload)), env(), now)).rejects.toMatchObject({ status: 401 });
  });
  it("abgelehnt: ohne Token, kaputte Signatur, unbekannter Schlüssel", async () => {
    await setup();
    await expect(requireAdmin(req(), env(), now)).rejects.toMatchObject({ status: 401 });
    const t = await token(good);
    await expect(requireAdmin(req(t.slice(0, -4) + "AAAA"), env(), now)).rejects.toMatchObject({ status: 401 });
    await expect(requireAdmin(req(await token(good, "k2")), env(), now)).rejects.toMatchObject({ status: 401 });
  });
  it("ADMIN_EMAILS schränkt zusätzlich ein", async () => {
    await setup();
    const t = await token(good);
    await expect(requireAdmin(req(t), env({ ADMIN_EMAILS: "dino@example.org" }), now)).rejects.toMatchObject({ status: 403 });
    expect(await requireAdmin(req(t), env({ ADMIN_EMAILS: " dino@example.org, fabio@example.org " }), now)).toBe("fabio@example.org");
  });
  it("production ohne Access-Konfiguration: gesperrt", async () => {
    await expect(requireAdmin(req(), env({ ACCESS_AUD: "" }), now)).rejects.toMatchObject({ status: 503 });
  });
  it("lokal ohne Access: Entwicklungszugang", async () => {
    expect(await requireAdmin(req(), env({ ENVIRONMENT: "development", ACCESS_AUD: "" }), now)).toBe("dev@localhost");
  });
});

describe("Speicherfristen", () => {
  it("Anmeldungen nach 5 Jahren, Mails nach 90 Tagen", () => {
    const c = retentionCutoffs(new Date("2026-12-07T02:30:00.000Z"));
    expect(c.registrations.toISOString()).toBe("2021-12-07T02:30:00.000Z");
    expect(c.mails.toISOString()).toBe("2026-09-08T02:30:00.000Z");
  });
  it("29. Februar: Stichtag fällt auf den 1. März", () => {
    expect(retentionCutoffs(new Date("2028-02-29T12:00:00.000Z")).registrations.toISOString()).toBe("2023-03-01T12:00:00.000Z");
  });
});

describe("RPC für die Turnier-App", () => {
  it("gibt nur die nötigen Felder weiter, keine Kontaktdaten", async () => {
    const { toParticipant } = await import("../src/rpc-data");
    const row = {
      id: "r1",
      first_name: "Anna",
      last_name: "Muster",
      gender: "Weiblich",
      level: 3.25,
      status: "confirmed" as const,
      rank: 4,
      seeded: 1,
      email: "anna@example.org",
      phone: "0761 123",
      note: "geheim",
    };
    const p = toParticipant(row);
    expect(p).toEqual({ registrationId: "r1", firstName: "Anna", lastName: "Muster", gender: "Weiblich", level: 3.25, status: "confirmed", rank: 4, seeded: true });
    expect(JSON.stringify(p)).not.toMatch(/example|0761|geheim/);
  });
});

describe("Einladungen", () => {
  it("Zustand: offen, abgelaufen, eingelöst, zurückgezogen", async () => {
    const { invitationState } = await import("../src/domain/invitation");
    const exp = "2026-12-17T22:59:59.000Z";
    expect(invitationState({ status: "open", expires_at: exp }, new Date("2026-12-12T10:00:00Z"))).toBe("open");
    expect(invitationState({ status: "open", expires_at: exp }, new Date("2026-12-18T00:00:00Z"))).toBe("expired");
    expect(invitationState({ status: "used", expires_at: exp }, new Date("2026-12-18T00:00:00Z"))).toBe("used");
    expect(invitationState({ status: "revoked", expires_at: exp }, new Date("2026-12-12T00:00:00Z"))).toBe("revoked");
  });
  it("Platzvergabe je Modus und Phase", async () => {
    const { invitationPlacement } = await import("../src/domain/invitation");
    expect(invitationPlacement({ mode: "lottery" }, "published")).toBe("assign");
    expect(invitationPlacement({ mode: "lottery" }, "drawn")).toBe("blocked");
    expect(invitationPlacement({ mode: "lottery" }, "closed")).toBe("seed");
    expect(invitationPlacement({ mode: "lottery" }, "registration")).toBe("seed");
    expect(invitationPlacement({ mode: "first_come" }, "closed")).toBe("assign");
  });
  it("läuft zur Abmeldefrist ab, Link zeigt auf die Anmeldeseite", async () => {
    const { invitationExpiry, invitationUrl, looksLikeToken } = await import("../src/domain/invitation");
    expect(invitationExpiry(wa)).toBe("2026-12-17T22:59:59.000Z");
    expect(invitationUrl("https://www.padelclub-freiburg.de/", wa, "abc_DEF-123")).toBe("https://www.padelclub-freiburg.de/winter-americano?einladung=abc_DEF-123");
    expect(looksLikeToken("kurz")).toBe(false);
    expect(looksLikeToken("x".repeat(32))).toBe(true);
    expect(looksLikeToken("x".repeat(31) + "'")).toBe(false);
  });
});
