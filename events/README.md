# pcf-events – Event-Anmeldungen des Padel Club Freiburg e.V.

Cloudflare Worker für Anmeldungen zu Vereins-Events (Americanos, Turniere …). Er speichert die Anmeldungen in einer D1-Datenbank, verschickt die Mails über Cloudflare Email Sending und bietet einen Admin-Bereich hinter Cloudflare Access. Die Seiten (Anmeldung, Abmeldung, Admin) gehören zur Astro-Website im selben Repo.

| Was | Wo |
| --- | --- |
| Worker | `www.padelclub-freiburg.de/api/events/*` (Route; alles andere liefert weiter Cloudflare Pages aus) |
| Datenbank | D1 `pcf-events` im Vereinskonto, Jurisdiction EU |
| Mails | Cloudflare Email Sending, Absender `info@padelclub-freiburg.de` (Antworten landen im Postfach) |
| Admin | `https://www.padelclub-freiburg.de/admin/events` (Cloudflare Access) |
| Abmeldung | `https://www.padelclub-freiburg.de/abmelden?t=…` (Link in jeder Mail) |
| Deployment | GitHub Actions, `.github/workflows/events-worker.yml`, bei jedem Push auf `main` |

Aufbau und Muster (Mail-Provider, Outbox, Deployment nur über Actions) sind von der PCF Liga übernommen.

## Ablauf

Jedes Event hat einen Modus:

- **`lottery` (Losverfahren)**, z. B. Winter-Americano: Anmeldung bis zum Anmeldeschluss, alle kommen in den Lostopf und bekommen eine Eingangsmail. Danach lost der Admin. **Gesetzte** bekommen zuerst einen Platz, die übrigen Plätze werden zufällig verteilt, der Rest bildet in Losreihenfolge die Warteliste. Erst beim **Veröffentlichen** gehen die Mails „Du bist dabei“ bzw. „Warteliste (Platz X)“ raus. Ab dann rückt bei jeder Absage automatisch die nächste Person nach und bekommt eine Mail.
- **`first_come` (Reihenfolge)**: Plätze nach Reihenfolge der Anmeldung, danach Warteliste, Nachrücken sofort.

Phasen (im Admin oben sichtbar): Anmeldung läuft → Anmeldeschluss vorbei → gelost → veröffentlicht.

Abmelden per Link geht bis zur Abmeldefrist. Danach zeigt die Abmeldeseite die Kontaktpersonen; der Admin kann weiter abmelden, die Warteliste rückt dann trotzdem automatisch nach. Kurz vor dem Event Nachrückende zusätzlich per WhatsApp informieren.

## Admin: was wann zu tun ist (Losverfahren)

1. **Während der Anmeldung:** Personen, die sicher einen Platz bekommen sollen, auf **Setzen**. Wer nicht teilnehmen darf (z. B. kein Mitglied), auf **Ausschließen** (ohne Mail).
2. **Nach dem Anmeldeschluss:** Gesetzte prüfen, **Losung durchführen**. Noch geht keine Mail raus. Gefällt etwas nicht (z. B. jemand vergessen zu setzen): **Losung zurücksetzen**, korrigieren, neu losen.
3. **Veröffentlichen und Mails senden.** Wer zwischen Losung und Veröffentlichung abgesagt hat, wird vorher aufgefüllt.
4. **Danach:** Absagen laufen automatisch. Wer von der Warteliste trotzdem fest dazu soll: **Bestätigen** (auch über die Platzzahl hinaus). **Freie Plätze auffüllen** nach einer Erhöhung der Platzzahl. **CSV herunterladen** für die Gruppeneinteilung (Level, Geschlecht).

## Einladungen (Nachmelden nach Anmeldeschluss)

Im Admin unter **„Einladungen zum Nachmelden“**: **Einladung erstellen** (Notiz „für wen“, nur im Admin sichtbar) → persönlicher Link `<pagePath>?einladung=<token>`, mit **Link kopieren** oder **Per WhatsApp senden** weitergeben.

- Der Link öffnet das normale Anmeldeformular, **auch nach Anmeldeschluss**. Gleiche Felder, gleiche Prüfung, gleiche Mails, deshalb kommt die Person auch normal in die Turnier-App.
- Er gilt für **genau eine Anmeldung** und **bis zur Abmeldefrist** des Events. Danach lassen sich keine Einladungen mehr erstellen.
- **Platz:** nach der Veröffentlichung (bzw. im Modus `first_come`) sofort „dabei“, solange `confirmed < capacity`, sonst ans Ende der Warteliste. Vor der Losung kommt die Person in den Lostopf und ist gesetzt. Zwischen Losung und Veröffentlichung lässt sich der Link nicht einlösen.
- Liste mit Status (offen, eingelöst von …, zurückgezogen, abgelaufen); offene Einladungen lassen sich **zurückziehen**.
- Technik: Tabelle `invitation` (Migration `0002_einladungen.sql`), Regeln in `src/domain/invitation.ts`, Einlösen und Anmelden in einem D1-Batch (die Anmeldung entsteht nur, wenn die Einladung in diesem Moment offen ist; gleichzeitiges Einlösen ist getestet). Die Anmeldung trägt `extra = {"invitation":true}`, das Protokoll `angemeldet-per-einladung`.

Jede Aktion steht mit der Admin-Adresse im `audit_log`. Unter „Mails“ steht, was verschickt ist, was noch in der Warteschlange liegt und was nach 5 Versuchen fehlgeschlagen ist (Knopf „erneut senden“).

## Einrichtung (einmalig, Fabio im Dashboard)

Claude Code hat keinen Cloudflare-Zugang (wie bei der Liga). Diese Schritte macht Fabio:

1. **D1 anlegen:** Workers & Pages → D1 → Create → Name `pcf-events`, Location: **Jurisdiction EU**. Die **Database ID** an Claude geben; sie kommt in `wrangler.jsonc` unter `env.production.d1_databases`.
2. **API-Token für GitHub:** My Profile → API Tokens → Create Token → Vorlage **„Edit Cloudflare Workers“**, dazu **Account → D1 → Edit**. Account: Vereinskonto, Zone: `padelclub-freiburg.de`. Im Repo `padelclubFreiburg/vereinswebsite` unter Settings → Secrets and variables → Actions als `CLOUDFLARE_API_TOKEN` speichern, die Account-ID als `CLOUDFLARE_ACCOUNT_ID`.
3. **Cloudflare Access** (Zero Trust, Free-Plan reicht bis 50 Personen):
   - Beim ersten Mal einen Team-Namen wählen. Anmeldung per **One-time PIN** (Code per Mail) ist Standard.
   - Access → Applications → Add an application → **Self-hosted**. Name „PCF Events Admin“, Session 24 h.
   - Zwei Ziele in **einer** Anwendung: `www.padelclub-freiburg.de` Pfad `admin/events` und `www.padelclub-freiburg.de` Pfad `api/events/admin`.
   - Policy „Allow“, Include → Emails: die Adressen von Fabio und Dino.
   - **Application Audience (AUD) Tag** und **Team-Domain** (`<team>.cloudflareaccess.com`) an Claude geben; beides kommt in `wrangler.jsonc` (`ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`, kein Secret).
4. **Email Sending** ist für `padelclub-freiburg.de` schon eingerichtet (Liga). Nichts zu tun. Das Tageslimit (800 Mails, Stand 16.11.2026) gilt fürs ganze Konto, also Liga und Events zusammen.
5. **Optional, nach dem ersten Deploy:** Worker `pcf-events` → Settings → Variables and Secrets → Typ **Secret** `ADMIN_EMAILS` = `fabio@…,dino@…`. Dann reicht eine falsch eingestellte Access-Regel allein nicht für den Admin-Zugang.
6. **Live schalten:** PR mergen → Workflow „Events-Worker“ läuft → `https://www.padelclub-freiburg.de/api/events/health` zeigt die Version. Dann mit eigener Adresse anmelden, Mail prüfen, über den Link abmelden, im Admin nachsehen und die Testzeilen über „Ausschließen“ aus der Zählung nehmen (oder in der D1-Konsole löschen).

Ohne `ACCESS_AUD` antwortet die Admin-API in production mit 503, ohne Database ID schlägt der Deploy-Schritt „Migrationen“ fehl.

## Lokal entwickeln und testen

```bash
cd events
npm ci --legacy-peer-deps        # npm stolpert sonst über Peer-Dependencies
npm run db:migrate               # lokale D1 anlegen
npm run dev                      # Worker auf http://localhost:8787
```

In einem zweiten Terminal im Repo-Ordner `npm run dev`: Die Website läuft auf `http://localhost:4321` und leitet `/api/events` an den Worker weiter (`astro.config.mjs`). Lokal gehen keine Mails raus, sie stehen mit dem Marker `[pcf-events-mail]` in der Konsole. Der Admin-Bereich ist lokal ohne Access offen (`dev@localhost`). Lokal gibt es zusätzlich die Test-Events aus `src/config/dev-events.ts`.

```bash
npm run typecheck
npm test                         # Unit-Tests (Losung, Prüfung, Phasen, CSV, Mails, Access-Token)
npm run test:api                 # ganzer Ablauf gegen einen eigenen wrangler dev mit frischer D1
```

Zeitpunkte (Anmeldeschluss, Fristen) lassen sich lokal mit dem Header `X-Test-Now: 2026-12-12T09:00:00+01:00` verstellen. In production wird der Header ignoriert.

## API

Öffentlich:

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /api/events/health` | Version und Events |
| `GET /api/events/:id/status` | Phase, offen, Zahl der Anmeldungen (Zähler auf der Seite) |
| `POST /api/events/:id/register` | Anmeldung (JSON: `firstName, lastName, email, phone, gender, level, note, cancellationPromise, privacy, website`; optional `photoConsent`, wird gespeichert, aber im Admin und in der CSV derzeit nicht angezeigt, weil das Winter-Americano keine Foto-Einwilligung abfragt) |
| `GET /api/events/registration?t=…` | Abmeldeseite: Event, Vorname, Status, ob Abmelden geht |
| `POST /api/events/cancel` | Abmelden (`{ token }`) |
| `GET /api/events/invitation?t=…` | Anmeldeseite: Gilt die Einladung? (`placement`: `assign`, `seed`, `blocked`; freie Plätze, Ablauf) |
| `POST /api/events/:id/register` mit `invitation` | Anmeldung über eine Einladung, auch nach Anmeldeschluss |

Admin (Cloudflare Access): `GET /api/events/admin/events`, `GET /api/events/admin/events/:id`, `POST …/:id/registrations/:rid` (`action`: `seed`, `unseed`, `exclude`, `cancel`, `reinstate`, `confirm`, `note`), `POST …/:id/draw | reset-draw | publish | fill | test-mail | retry-mails`, `GET …/:id/export.csv`, `POST …/:id/invitations` (`{ label? }`), `POST …/:id/invitations/:iid/revoke`. Die Einladungen stehen in `GET …/:id` unter `invitations`.

### RPC für andere Worker

`src/rpc.ts` exportiert die Klasse `EventsRpc` (`WorkerEntrypoint`). Andere Worker im Vereinskonto binden sie per Service Binding, z. B. die Turnier-App `pcf-americano` (Repo `padelclubFreiburg/Americano-App`):

```jsonc
"services": [{ "binding": "EVENTS", "service": "pcf-events", "entrypoint": "EventsRpc" }]
```

| Methode | Ergebnis |
| --- | --- |
| `listEvents()` | alle Events: `id`, `name`, `date` (Text), `mode`, `capacity`, Zahl der Anmeldungen je Status |
| `listParticipants(eventId)` | alle Anmeldungen des Events (jeder Status), sortiert nach Rang: `registrationId`, `firstName`, `lastName`, `gender`, `level`, `status`, `rank`, `seeded` |

Nicht öffentlich erreichbar und ohne Token. Übergeben werden **keine** E-Mail-Adressen, Telefonnummern, Notizen oder Abmelde-Tokens (`src/rpc-data.ts`, Test in `test/unit.test.ts`). Nur lesen. Ändert sich der Vertrag, `Americano-App/src/shared/events.ts` mitziehen; neue Felder nur ergänzen, nichts umbenennen.

Fehler kommen als `{ ok: false, error, fields? }` mit verständlicher Meldung in Du-Form. Schreibende Anfragen müssen von der eigenen Website kommen (Origin-Prüfung), Anmeldungen sind auf 10 pro Minute und IP begrenzt, ein verstecktes Feld `website` fängt Bots ab.

## Dateien

```
wrangler.jsonc              Bindings, Routen, Variablen (lokal und production)
migrations/                 D1-Schema (wrangler d1 migrations)
src/index.ts                Einstieg (fetch, Cron)
src/routes.ts               Routen
src/registrations.ts        anmelden, abmelden, nachrücken, losen, veröffentlichen, Admin-Aktionen
src/domain/                 reine Logik: Phasen, Losung, Prüfung der Eingaben, Einladungen
src/config/                 Events (eine Datei je Event), events.ts (Liste), dev-events.ts (nur lokal)
src/mail/                   Vorlagen, Provider (Email Sending / Konsole), Outbox mit Wiederholung
src/admin/access.ts         Prüfung des Cloudflare-Access-Tokens
src/rpc.ts, src/rpc-data.ts RPC-Schnittstelle EventsRpc für die Turnier-App (nur lesen, ohne Kontaktdaten)
src/retention.ts            Speicherfristen (täglicher Cron)
test/                       Unit-Tests (vitest) und API-Integrationstest
```

Auf der Website: `src/pages/winter-americano.astro`, `src/pages/abmelden.astro`, `src/pages/admin/events.astro`, `src/lib/events-api.ts`.

## Neues Event

1. `src/config/<event-id>.ts` nach dem Vorbild von `winter-americano-2026.ts` anlegen (Modus, Plätze, Fristen mit Zeitzone, Texte für die Mails) und in `src/config/events.ts` eintragen. `npm test` prüft die Konfiguration.
2. Anmeldeseite auf der Website bauen: `src/pages/winter-americano.astro` kopieren, `EVENT_ID` und Texte anpassen, neue Seite in `NICHT_IN_SITEMAP` (`astro.config.mjs`) eintragen, wenn sie nur intern geteilt wird. Die Einladungen (`?einladung=…`) funktionieren mit der kopierten Seite ohne Änderung; `pagePath` in der Konfiguration muss zur Seite passen, er steht im Einladungslink.
3. Abmeldeseite und Admin funktionieren für alle Events ohne Änderung.

Weitere Formularfelder speichert die Spalte `extra` (JSON) ohne Migration; dafür `validateRegistration` erweitern.

## Erweitern: Bezahlung und mehr

- **Bezahlung (Stripe):** neuer Status `payment_pending` (Migration: SQLite kann die CHECK-Regel nicht ändern, die Tabelle muss neu angelegt und umkopiert werden), Spalten für Betrag und Stripe-Sitzung. Bei der Anmeldung eine Stripe-Checkout-Session anlegen; ein Webhook (`POST /api/events/stripe-webhook`, Secret als Worker-Secret) setzt nach der Zahlung den Status und legt die Mail in die Outbox. Vorlage: PCF Liga, `app/src/server/payment/` (Provider, Checkout, Webhook) und ADR 0020 dort.
- **Mitgliederprüfung (easyVerein):** Vorlage in der PCF Liga, `app/src/server/membership/easyverein.ts` und ADR 0021 dort. Die alte Pages Function dafür ist entfernt (Git-Verlauf vor dem Commit „Alte Eventseiten entfernt“).
- **Turnier-App:** liest die Anmeldungen über die RPC-Schnittstelle (Abschnitt „RPC für andere Worker“), nicht über die D1 direkt.

## Datenschutz

- Gespeichert werden Name, E-Mail, Mobilnummer, Geschlecht, Playtomic-Level und Anmerkung, in der EU-Jurisdiktion von D1. Mails laufen über Cloudflare Email Sending. Beides steht in der Datenschutzerklärung (`src/pages/datenschutz.astro`, Abschnitt 5).
- Lokal und in Tests stehen nur erfundene Daten, im Repo keine Personendaten.
- **Speicherfristen, automatisch** (täglicher Cron 2:30 UTC, `src/retention.ts`):
  - Anmeldungen und Änderungsprotokoll 5 Jahre nach der Anmeldung, also spätestens 5 Jahre nach der Veranstaltung (Entscheidung Fabio, 7.12.2026)
  - erledigte Mails der Outbox (mit Empfängeradresse) nach 90 Tagen
  - Einladungen (Notiz, wer sie erstellt hat) 5 Jahre nach dem Erstellen
  - Ändert sich eine Frist, auch die Datenschutzerklärung anpassen.
- Früher löschen geht per Hand in der D1-Konsole, z. B. für ein Event:
  `DELETE FROM mail_outbox WHERE event_id = '…'; DELETE FROM audit_log WHERE event_id = '…'; DELETE FROM invitation WHERE event_id = '…'; DELETE FROM registration WHERE event_id = '…';`
