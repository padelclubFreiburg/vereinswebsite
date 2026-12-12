// Integrationstest der API gegen wrangler dev (npm run test:api).
// Startet einen eigenen Worker mit frischer lokaler D1 auf Port 8788 und spielt den ganzen
// Ablauf durch: Anmeldung, Losung mit Gesetzten, Veröffentlichung, Abmelden, Nachrücken,
// Admin-Aktionen, Fristen, CSV, Modus „Reihenfolge“ und gleichzeitige Anmeldungen.
// Mails landen lokal in der Konsole (Marker [pcf-events-mail]); daraus liest der Test die Abmeldelinks.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8788;
const BASE = `http://localhost:${PORT}`;
const ORIGIN = "http://localhost:4321";
const EV = "winter-americano-2026";
const T_REG = "2026-12-08T10:00:00+01:00";
const T_CLOSED = "2026-12-12T09:00:00+01:00";
const T_LATE = "2026-12-18T09:00:00+01:00";

const persist = mkdtempSync(join(tmpdir(), "pcf-events-test-"));
const wrangler = join(ROOT, "node_modules", ".bin", "wrangler");
execFileSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", persist], { cwd: ROOT, stdio: "ignore" });
const dev = spawn(wrangler, ["dev", "--port", String(PORT), "--persist-to", persist, "--test-scheduled"], {
  cwd: ROOT,
  env: { ...process.env, NO_COLOR: "1", WRANGLER_SEND_METRICS: "false" },
});
let log = "";
dev.stdout.on("data", (d) => (log += d));
dev.stderr.on("data", (d) => (log += d));

let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${msg}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, { body, now, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method === "POST" ? { Origin: ORIGIN } : {}),
      ...(now ? { "X-Test-Now": now } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

function mails() {
  return log
    .split("\n")
    .filter((l) => l.includes("[pcf-events-mail]"))
    .map((l) => JSON.parse(l.slice(l.indexOf("{"))));
}
const mailsTo = (email) => mails().filter((m) => m.to === email);
function tokenFor(email) {
  for (const m of mailsTo(email)) {
    const match = m.text.match(/abmelden\?t=([A-Za-z0-9_-]+)/);
    if (match) return match[1];
  }
  return null;
}
async function waitFor(fn, label, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(200);
  }
  check(false, `Zeitüberschreitung: ${label}`);
  return false;
}

const person = (i, extra = {}) => ({
  firstName: `Vorname${i}`,
  lastName: `Nachname${i}`,
  email: `p${String(i).padStart(2, "0")}@test.de`,
  phone: `+49 171 ${1000000 + i}`,
  gender: ["Weiblich", "Männlich", "Divers"][i % 3],
  level: String((i % 7) + 0.5).replace(".", ","),
  note: i === 1 ? "Bringe Kuchen mit" : "",
  photoConsent: i % 2 === 0,
  cancellationPromise: true,
  privacy: true,
  website: "",
  ...extra,
});
const email = (i) => `p${String(i).padStart(2, "0")}@test.de`;

async function detail(now = T_CLOSED) {
  return (await call("GET", `/api/events/admin/events/${EV}`, { now })).json;
}
async function idOf(i) {
  return (await detail()).registrations.find((r) => r.email === email(i)).id;
}
async function regOf(i, now) {
  return (await detail(now)).registrations.find((r) => r.email === email(i));
}

try {
  await waitFor(async () => (await call("GET", "/api/events/health").catch(() => ({ status: 0 }))).status === 200, "Worker startet", 60000);

  console.log("\n== Anmeldung (Losverfahren)");
  for (let i = 1; i <= 40; i++) {
    const r = await call("POST", `/api/events/${EV}/register`, { body: person(i), now: T_REG });
    if (r.status !== 200 || r.json.status !== "registered") check(false, `Anmeldung ${i}: ${r.text}`);
  }
  let st = (await call("GET", `/api/events/${EV}/status`, { now: T_REG })).json;
  check(st.registrations === 40 && st.open === true && st.phase === "registration", "40 Anmeldungen, Anmeldung offen");

  const dup = await call("POST", `/api/events/${EV}/register`, { body: person(1, { email: "P01@Test.de" }), now: T_REG });
  check(dup.status === 409 && /schon eine Anmeldung/.test(dup.json.error), "doppelte E-Mail (Groß/klein egal) abgelehnt");
  const bot = await call("POST", `/api/events/${EV}/register`, { body: person(99, { website: "http://spam" }), now: T_REG });
  check(bot.status === 200, "Honeypot: normale Antwort für Bots");
  const bad = await call("POST", `/api/events/${EV}/register`, { body: person(98, { level: "7,5" }), now: T_REG });
  check(bad.status === 400 && bad.json.fields?.level, "Level 7,5 abgelehnt");
  const foreign = await call("POST", `/api/events/${EV}/register`, { body: person(97), now: T_REG, headers: { Origin: "https://fremd.example" } });
  check(foreign.status === 403, "fremde Herkunft abgelehnt");
  st = (await call("GET", `/api/events/${EV}/status`, { now: T_REG })).json;
  check(st.registrations === 40, "Bot und Fehlversuche nicht gespeichert");

  await waitFor(() => mails().filter((m) => /^Anmeldung eingegangen/.test(m.subject)).length === 40, "40 Eingangsmails");
  const received = mailsTo(email(1))[0];
  check(/Du bist im Lostopf/.test(received.text) && /Fr\., 11\.12\.2026, 23:59 Uhr/.test(received.text) && /Am Samstag, 12\.12\./.test(received.text), "Eingangsmail: Lostopf, Anmeldeschluss, Losdatum");
  check(!mails().some((m) => /undefined|null|NaN/.test(m.text + m.subject)), "keine undefined/null in Mails");

  console.log("\n== Abmelden vor der Losung");
  const t40 = tokenFor(email(40));
  let look = (await call("GET", `/api/events/registration?t=${t40}`, { now: T_REG })).json;
  check(look.canCancel === true && look.status === "registered" && look.event.name === "Winter-Americano 2026", "Abmeldeseite: Daten und canCancel");
  let c = await call("POST", "/api/events/cancel", { body: { token: t40 }, now: T_REG });
  check(c.status === 200 && c.json.already === false, "p40 aus dem Lostopf abgemeldet");
  c = await call("POST", "/api/events/cancel", { body: { token: t40 }, now: T_REG });
  check(c.json.already === true, "zweites Abmelden: „bereits abgemeldet“");
  check((await call("GET", "/api/events/registration?t=falsch-falsch-falsch-123", { now: T_REG })).status === 404, "falscher Token: 404");
  await waitFor(() => mailsTo(email(40)).some((m) => /^Abmeldung bestätigt/.test(m.subject)), "Abmeldemail p40");

  console.log("\n== Admin: setzen, losen, zurücksetzen");
  const evs = (await call("GET", "/api/events/admin/events", { now: T_REG })).json;
  check(evs.actor === "dev@localhost" && evs.events.some((e) => e.id === EV), "Admin-Liste lokal ohne Access");
  for (const i of [39, 38]) {
    const r = await call("POST", `/api/events/admin/events/${EV}/registrations/${await idOf(i)}`, { body: { action: "seed" }, now: T_REG });
    check(r.status === 200, `p${i} gesetzt`);
  }
  let d = await call("POST", `/api/events/admin/events/${EV}/draw`, { now: T_REG });
  check(d.status === 409 && /läuft noch/.test(d.json.error), "Losen vor Anmeldeschluss abgelehnt");
  const late = await call("POST", `/api/events/${EV}/register`, { body: person(41), now: T_CLOSED });
  check(late.status === 409 && /geschlossen/.test(late.json.error), "Anmeldung nach Schluss abgelehnt");

  d = await call("POST", `/api/events/admin/events/${EV}/draw`, { now: T_CLOSED });
  check(d.status === 200 && d.json.confirmed === 36 && d.json.waitlist === 3 && d.json.seeded === 2, "gelost: 36 dabei, 3 Warteliste, 2 gesetzt");
  let r38 = await regOf(38),
    r39 = await regOf(39);
  // Im Test haben alle dieselbe Anmeldezeit (feste Uhr), die Reihenfolge der beiden ist deshalb offen.
  check(r38.status === "confirmed" && r39.status === "confirmed" && [r38.rank, r39.rank].sort().join() === "1,2", "Gesetzte haben Rang 1 und 2");
  check((await call("POST", `/api/events/admin/events/${EV}/draw`, { now: T_CLOSED })).status === 409, "zweites Losen abgelehnt");
  const seedLate = await call("POST", `/api/events/admin/events/${EV}/registrations/${await idOf(1)}`, { body: { action: "seed" }, now: T_CLOSED });
  check(seedLate.status === 409, "Setzen nach der Losung abgelehnt");
  check(!mails().some((m) => /^Du bist dabei|^Warteliste/.test(m.subject)), "vor der Veröffentlichung keine Ergebnis-Mails");

  const reset = await call("POST", `/api/events/admin/events/${EV}/reset-draw`, { now: T_CLOSED });
  let det = await detail();
  check(reset.status === 200 && det.event.phase === "closed" && det.event.counts.registered === 39, "Losung zurückgesetzt: 39 wieder im Lostopf");
  d = await call("POST", `/api/events/admin/events/${EV}/draw`, { now: T_CLOSED });
  check(d.status === 200 && d.json.confirmed === 36, "neu gelost");

  console.log("\n== Absage nach Losung, vor Veröffentlichung");
  det = await detail();
  const confirmedOthers = det.registrations.filter((r) => r.status === "confirmed" && !r.seeded);
  const xEmail = confirmedOthers[0].email;
  c = await call("POST", "/api/events/cancel", { body: { token: tokenFor(xEmail) }, now: T_CLOSED });
  det = await detail();
  check(c.status === 200 && det.event.counts.confirmed === 35 && det.event.counts.waitlist === 3, "Absage vor Veröffentlichung: niemand rückt sofort nach");

  console.log("\n== Veröffentlichen");
  const firstWait = det.registrations.find((r) => r.status === "waitlist" && r.waitlistPosition === 1).email;
  const pub = await call("POST", `/api/events/admin/events/${EV}/publish`, { now: T_CLOSED });
  check(pub.status === 200 && pub.json.confirmed === 36 && pub.json.waitlist === 2, "veröffentlicht: freier Platz vorher aufgefüllt (36/2)");
  await waitFor(() => mails().filter((m) => /^(Du bist dabei|Warteliste)/.test(m.subject)).length === 38, "38 Ergebnis-Mails");
  check(mailsTo(firstWait).some((m) => /^Du bist dabei/.test(m.subject)) && !mailsTo(firstWait).some((m) => /nachgerückt/.test(m.subject)), "aufgefüllte Person: „Du bist dabei“, keine Nachrück-Mail");
  const waitSubjects = mails().filter((m) => /^Warteliste/.test(m.subject)).map((m) => m.subject).sort();
  check(waitSubjects.join("|") === "Warteliste: Winter-Americano 2026 (Platz 1)|Warteliste: Winter-Americano 2026 (Platz 2)", "Warteliste-Mails mit Platz 1 und 2");
  const dabei = mails().find((m) => /^Du bist dabei/.test(m.subject));
  check(/Losung ist durch/.test(dabei.text) && /Do\., 17\.12\.2026, 23:59 Uhr/.test(dabei.text) && /abmelden\?t=/.test(dabei.text), "„Du bist dabei“: Abmeldefrist und Link");
  check((await call("POST", `/api/events/admin/events/${EV}/publish`, { now: T_CLOSED })).status === 409, "zweites Veröffentlichen abgelehnt");
  st = (await call("GET", `/api/events/${EV}/status`, { now: T_CLOSED })).json;
  check(st.phase === "published" && st.open === false, "Status: veröffentlicht, Anmeldung zu");

  console.log("\n== Absage nach Veröffentlichung → Nachrücken");
  det = await detail();
  const w1 = det.registrations.find((r) => r.waitlistPosition === 1).email;
  const w2 = det.registrations.find((r) => r.waitlistPosition === 2).email;
  const yEmail = det.registrations.find((r) => r.status === "confirmed" && !r.seeded && r.email !== firstWait).email;
  c = await call("POST", "/api/events/cancel", { body: { token: tokenFor(yEmail) }, now: T_CLOSED });
  check(c.status === 200 && /nachrücken/.test(c.json.text), "Absage bestätigt mit Hinweis aufs Nachrücken");
  det = await detail();
  check(det.event.counts.confirmed === 36 && det.event.counts.waitlist === 1, "Warteliste Platz 1 ist nachgerückt (36/1)");
  check(det.registrations.find((r) => r.email === w1).status === "confirmed" && det.registrations.find((r) => r.email === w2).waitlistPosition === 1, "w1 dabei, w2 jetzt Platz 1");
  await waitFor(() => mailsTo(w1).some((m) => /^Du bist nachgerückt/.test(m.subject)), "Nachrück-Mail an w1");
  await waitFor(() => mailsTo(yEmail).some((m) => /^Abmeldung bestätigt/.test(m.subject)), "Abmeldemail an y");

  console.log("\n== Admin-Aktionen nach Veröffentlichung");
  const confirmW2 = await call("POST", `/api/events/admin/events/${EV}/registrations/${det.registrations.find((r) => r.email === w2).id}`, { body: { action: "confirm" }, now: T_CLOSED });
  det = await detail();
  check(confirmW2.status === 200 && det.event.counts.confirmed === 37 && det.event.counts.waitlist === 0, "w2 vom Admin bestätigt (37, über Kapazität erlaubt)");
  await waitFor(() => mailsTo(w2).some((m) => /^Du bist nachgerückt/.test(m.subject)), "Nachrück-Mail an w2");

  const wEmail = det.registrations.find((r) => r.status === "confirmed" && !r.seeded && ![firstWait, w1, w2].includes(r.email)).email;
  const before = mailsTo(wEmail).length;
  const excl = await call("POST", `/api/events/admin/events/${EV}/registrations/${det.registrations.find((r) => r.email === wEmail).id}`, { body: { action: "exclude" }, now: T_CLOSED });
  det = await detail();
  check(excl.status === 200 && det.event.counts.confirmed === 36 && det.event.counts.excluded === 1, "ausgeschlossen: 36 dabei");
  await sleep(500);
  check(mailsTo(wEmail).length === before, "Ausschluss verschickt keine Mail");
  const rein = await call("POST", `/api/events/admin/events/${EV}/registrations/${det.registrations.find((r) => r.email === wEmail).id}`, { body: { action: "reinstate" }, now: T_CLOSED });
  det = await detail();
  check(rein.status === 200 && det.registrations.find((r) => r.email === wEmail).status === "waitlist", "wieder aufgenommen: auf die Warteliste (alles voll)");
  const note = await call("POST", `/api/events/admin/events/${EV}/registrations/${det.registrations.find((r) => r.email === wEmail).id}`, { body: { action: "note", note: "Kein Mitglied?" }, now: T_CLOSED });
  check(note.status === 200 && (await detail()).registrations.find((r) => r.email === wEmail).admin_note === "Kein Mitglied?", "Admin-Notiz gespeichert");
  const fill = await call("POST", `/api/events/admin/events/${EV}/fill`, { now: T_CLOSED });
  check(fill.status === 200 && fill.json.promoted === 0, "Auffüllen ohne freie Plätze: 0");

  console.log("\n== Einladungen (Nachmelden nach Anmeldeschluss)");
  const tokenOf = (u) => new URL(u).searchParams.get("einladung");
  let inv = await call("POST", `/api/events/admin/events/${EV}/invitations`, { body: { label: "für Gast 1" }, now: T_CLOSED });
  check(inv.status === 200 && /\/winter-americano\?einladung=/.test(inv.json.url) && inv.json.expiresAt === "2026-12-17T22:59:59.000Z" && inv.json.label === "für Gast 1", "Einladung erstellt: Link, Ablauf zur Abmeldefrist, Notiz");
  const invTok = tokenOf(inv.json.url);
  let lk = await call("GET", `/api/events/invitation?t=${invTok}`, { now: T_CLOSED });
  check(lk.status === 200 && lk.json.placement === "assign" && lk.json.eventId === EV && !("label" in lk.json), "Einladung gültig, Platz wird direkt vergeben, Notiz bleibt intern");
  check((await call("GET", "/api/events/invitation?t=gibt-es-nicht-1234567890", { now: T_CLOSED })).status === 404, "unbekannte Einladung: 404");
  check((await call("POST", `/api/events/${EV}/register`, { body: person(91), now: T_CLOSED })).status === 409, "ohne Einladung bleibt die Anmeldung zu");
  let ri = await call("POST", `/api/events/${EV}/register`, { body: person(91, { invitation: invTok }), now: T_CLOSED });
  check(ri.status === 200 && ri.json.status === "waitlist" && ri.json.position === 2 && ri.json.invitation === true, "mit Einladung nach Schluss angemeldet; alles voll → Warteliste Platz 2");
  await waitFor(() => mailsTo(email(91)).some((m) => /^Warteliste/.test(m.subject)), "Mail „Warteliste“ an die eingeladene Person");
  ri = await call("POST", `/api/events/${EV}/register`, { body: person(92, { invitation: invTok }), now: T_CLOSED });
  check(ri.status === 410 && /schon für eine Anmeldung genutzt/.test(ri.json.error), "Einladung nur einmal einlösbar");
  det = await detail();
  const used = det.invitations.find((i) => i.label === "für Gast 1");
  check(used.state === "used" && used.usedBy === "Vorname91 Nachname91" && used.registrationStatus === "waitlist", "Admin sieht: eingelöst von, Status der Anmeldung");

  inv = await call("POST", `/api/events/admin/events/${EV}/invitations`, { body: {}, now: T_CLOSED });
  const revTok = tokenOf(inv.json.url);
  let rv = await call("POST", `/api/events/admin/events/${EV}/invitations/${inv.json.id}/revoke`, { now: T_CLOSED });
  check(rv.status === 200, "Einladung zurückgezogen");
  rv = await call("POST", `/api/events/admin/events/${EV}/invitations/${inv.json.id}/revoke`, { now: T_CLOSED });
  check(rv.status === 409, "zweimal zurückziehen abgelehnt");
  lk = await call("GET", `/api/events/invitation?t=${revTok}`, { now: T_CLOSED });
  check(lk.status === 410 && /gilt nicht mehr/.test(lk.json.error), "zurückgezogene Einladung gilt nicht");
  check((await call("POST", `/api/events/${EV}/register`, { body: person(93, { invitation: revTok }), now: T_CLOSED })).status === 410, "zurückgezogene Einladung: Anmeldung abgelehnt");
  check((await call("POST", `/api/events/admin/events/${EV}/invitations`, { body: {}, now: T_LATE })).status === 409, "nach der Abmeldefrist keine neuen Einladungen");

  const TI = "test-einladung";
  check((await call("POST", `/api/events/${TI}/register`, { body: person(94) })).status === 409, "test-einladung: Anmeldung ohne Einladung zu");
  const tiTok = [];
  for (let k = 0; k < 4; k++) tiTok.push(tokenOf((await call("POST", `/api/events/admin/events/${TI}/invitations`, { body: { label: `T${k}` } })).json.url));
  const r1 = await call("POST", `/api/events/${TI}/register`, { body: person(94, { invitation: tiTok[0] }) });
  const r2 = await call("POST", `/api/events/${TI}/register`, { body: person(95, { invitation: tiTok[1] }) });
  const r3 = await call("POST", `/api/events/${TI}/register`, { body: person(96, { invitation: tiTok[2] }) });
  check(r1.json.status === "confirmed" && r2.json.status === "confirmed" && r3.json.status === "waitlist" && r3.json.position === 1, "freie Plätze: direkt dabei, danach Warteliste");
  await waitFor(() => mailsTo(email(94)).some((m) => /^Du bist dabei/.test(m.subject)), "Mail „Du bist dabei“ nach Einladung");
  const dupInv = await call("POST", `/api/events/${TI}/register`, { body: person(94, { invitation: tiTok[3] }) });
  check(dupInv.status === 409 && /schon eine Anmeldung/.test(dupInv.json.error), "schon angemeldet: abgelehnt");
  check((await call("GET", `/api/events/invitation?t=${tiTok[3]}`)).status === 200, "Einladung bleibt nach abgelehnter Anmeldung offen");
  lk = await call("GET", `/api/events/invitation?t=${tiTok[3]}`, { now: "2099-01-02T10:00:00+01:00" });
  check(lk.status === 410 && /abgelaufen/.test(lk.json.error), "nach der Abmeldefrist abgelaufen");
  check((await call("POST", `/api/events/${TI}/register`, { body: person(97, { invitation: tiTok[3] }), now: "2099-01-02T10:00:00+01:00" })).status === 410, "abgelaufene Einladung: Anmeldung abgelehnt");
  const burstInv = tokenOf((await call("POST", `/api/events/admin/events/${TI}/invitations`, { body: {} })).json.url);
  const race = await Promise.all([80, 81, 82].map((i) => call("POST", `/api/events/${TI}/register`, { body: person(i, { email: `race${i}@test.de`, invitation: burstInv }) })));
  check(race.filter((r) => r.status === 200).length === 1, "gleichzeitig mit derselben Einladung: nur eine Anmeldung");

  console.log("\n== Fristen");
  const zEmail = det.registrations.find((r) => r.status === "confirmed" && r.email !== wEmail).email;
  look = (await call("GET", `/api/events/registration?t=${tokenFor(zEmail)}`, { now: T_LATE })).json;
  check(look.canCancel === false && /Abmeldefrist ist vorbei/.test(look.message), "nach der Frist: Abmeldeseite zeigt Kontakt");
  c = await call("POST", "/api/events/cancel", { body: { token: tokenFor(zEmail) }, now: T_LATE });
  check(c.status === 409, "Abmelden nach der Frist abgelehnt");

  console.log("\n== CSV, Testmail, Cron");
  const csv = await call("GET", `/api/events/admin/events/${EV}/export.csv`, { now: T_CLOSED });
  // res.text() entfernt die BOM beim Dekodieren, deshalb die Rohbytes prüfen.
  const csvBytes = new Uint8Array(await (await fetch(`${BASE}/api/events/admin/events/${EV}/export.csv`, { headers: { "X-Test-Now": T_CLOSED } })).arrayBuffer());
  check(csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf, "CSV beginnt mit UTF-8-BOM (für Excel)");
  check(csv.status === 200 && csv.text.includes("Status;Gesetzt;Rang;Vorname;Nachname;E-Mail;Mobil") && csv.text.includes('"=""+49 171 1000001"""') && csv.text.includes("Bringe Kuchen mit"), "CSV mit Spalten, Telefon als Text, Anmerkung");
  check(/attachment; filename="winter-americano-2026-anmeldungen.csv"/.test(csv.headers.get("content-disposition") ?? ""), "CSV als Download");
  const tm = await call("POST", `/api/events/admin/events/${EV}/test-mail`, { now: T_CLOSED });
  check(tm.status === 200, "Testmail angelegt");
  await waitFor(() => mailsTo("dev@localhost").some((m) => /^Testmail/.test(m.subject)), "Testmail verschickt");
  const cron = await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`);
  check(cron.status === 200, "Cron läuft");
  det = await detail();
  check(det.mails.failed === 0 && det.mails.pending === 0, `Outbox leer, nichts fehlgeschlagen (${JSON.stringify(det.mails)})`);

  console.log("\n== Modus Reihenfolge (test-reihenfolge, 3 Plätze)");
  const fc = "test-reihenfolge";
  const fcEmails = [];
  for (let i = 1; i <= 4; i++) {
    const p = person(60 + i);
    fcEmails.push(p.email);
    const r = await call("POST", `/api/events/${fc}/register`, { body: p });
    const want = i <= 3 ? "confirmed" : "waitlist";
    check(r.status === 200 && r.json.status === want && (i <= 3 || r.json.position === 1), `Anmeldung ${i}: ${r.json.status}${r.json.position ? ` (Platz ${r.json.position})` : ""}`);
  }
  await waitFor(() => fcEmails.every((e) => mailsTo(e).length > 0), "Mails Modus Reihenfolge");
  check(mailsTo(fcEmails[0])[0].subject.startsWith("Du bist dabei") && mailsTo(fcEmails[3])[0].subject === "Warteliste: Test-Americano (Reihenfolge) (Platz 1)", "Reihenfolge: „Du bist dabei“ bzw. „Warteliste (Platz 1)“");
  c = await call("POST", "/api/events/cancel", { body: { token: tokenFor(fcEmails[1]) } });
  check(c.status === 200, "Reihenfolge: Absage");
  await waitFor(() => mailsTo(fcEmails[3]).some((m) => /^Du bist nachgerückt/.test(m.subject)), "Reihenfolge: Nachrücken mit Mail");

  console.log("\n== Gleichzeitige Anmeldungen (test-ansturm, 5 Plätze)");
  const burst = await Promise.all(
    Array.from({ length: 20 }, (_, i) => call("POST", "/api/events/test-ansturm/register", { body: person(70 + i, { email: `ansturm${i}@test.de` }) })),
  );
  const ok = burst.filter((r) => r.status === 200);
  const conf = ok.filter((r) => r.json.status === "confirmed").length;
  check(ok.length === 20 && conf === 5, `20 gleichzeitig: ${conf} dabei, ${ok.length - conf} Warteliste`);
  const positions = ok.filter((r) => r.json.status === "waitlist").map((r) => r.json.position).sort((a, b) => a - b);
  check(new Set(positions).size === 15, `Wartelistenplätze eindeutig (${positions.join(",")})`);

  console.log("\n== Speicherfristen (täglicher Cron)");
  const alt = person(90, { email: "alt2020@test.de" });
  const altReg = await call("POST", "/api/events/test-reihenfolge/register", { body: alt, now: "2020-01-15T10:00:00+01:00" });
  check(altReg.status === 200, "Anmeldung mit Datum 2020 angelegt");
  const regsOf = async (id) => (await call("GET", `/api/events/admin/events/${id}`)).json.registrations.map((r) => r.email);
  const vorher = await regsOf("test-reihenfolge");
  check(vorher.includes("alt2020@test.de"), "alte Anmeldung vor dem Löschlauf vorhanden");
  const cronAnzahl = readFileSync(join(ROOT, "wrangler.jsonc"), "utf8").split('"30 2 * * *"').length - 1;
  check(cronAnzahl === 2, "Cron für die Speicherfristen steht in wrangler.jsonc (lokal und production)");
  const lauf = await fetch(`${BASE}/__scheduled?cron=30+2+*+*+*`);
  check(lauf.status === 200, "Cron 30 2 * * * läuft");
  await waitFor(async () => !(await regsOf("test-reihenfolge")).includes("alt2020@test.de"), "alte Anmeldung gelöscht");
  const nachher = await regsOf("test-reihenfolge");
  check(nachher.length === vorher.length - 1 && fcEmails.every((e) => nachher.includes(e)), "aktuelle Anmeldungen bleiben");
  check((await regsOf(EV)).length === 41, "Winter-Americano unverändert (41 Zeilen mit Nachmeldung, auch Abgemeldete)");
  const altInv = await call("POST", "/api/events/admin/events/test-einladung/invitations", { body: { label: "alt" }, now: "2020-01-15T10:00:00+01:00" });
  check(altInv.status === 200, "Einladung mit Datum 2020 angelegt");
  await fetch(`${BASE}/__scheduled?cron=30+2+*+*+*`);
  await waitFor(async () => !(await call("GET", "/api/events/admin/events/test-einladung")).json.invitations.some((i) => i.label === "alt"), "alte Einladung gelöscht");
} catch (err) {
  check(false, `Abbruch: ${err?.stack ?? err}`);
} finally {
  dev.kill("SIGTERM");
  await sleep(500);
  rmSync(persist, { recursive: true, force: true });
  if (failures > 0 && process.env.DEBUG_LOG) console.log(log);
  console.log(failures === 0 ? "\nALLE API-TESTS OK" : `\n${failures} FEHLER`);
  process.exit(failures === 0 ? 0 : 1);
}
