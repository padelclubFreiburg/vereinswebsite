# CLAUDE.md – Vereinswebseite Padel Club Freiburg e.V.

Diese Datei vor jeder Änderung lesen. Sie fasst zusammen, wie die Seite gebaut ist, wo was liegt und welche Regeln gelten. Wenn sich am Aufbau etwas ändert, diese Datei im selben Commit mit anpassen.

- Live: https://www.padelclub-freiburg.de
- Repo: `padelclubFreiburg/vereinswebsite`, Standard-Branch `main`
- Sprache der Seite: Deutsch, Ansprache **Du**, gendern mit Doppelpunkt (`Spieler:innen`). Impressum und Datenschutz bleiben beim „Sie“.
- Verbindliches Erscheinungsbild: [`docs/ci-guide.md`](docs/ci-guide.md) (CI-Guide v1.5). Bei Farb-, Schrift-, Logo- oder Komponentenfragen gilt der Guide, nicht der bisherige Code.

## Stack

| Teil | Was |
| --- | --- |
| Framework | Astro 5 (statische Seite, `npm run build` → `dist/`) |
| Styling | Tailwind CSS v4 über `@tailwindcss/vite`. Tokens und Schrift-Stile in `src/styles/global.css`, `@tailwindcss/typography` für `prose` (News-Beiträge) |
| Integrationen | `@astrojs/mdx`, `@astrojs/sitemap`, `astro-icon` mit **Lucide** (`lucide:<name>`, https://lucide.dev/icons), `astro-navbar` (Mobilmenü, Dropdown), `astro-seo`, `marked` (Markdown in FAQ-Antworten) |
| Schriften | Inter (`@fontsource-variable/inter`) und Bebas Neue (`@fontsource/bebas-neue`, nur Latin), selbst gehostet über den Build. `public/fonts/` enthält nur die OFL-Lizenztexte. Nie Google Fonts einbinden. |
| Hosting | Cloudflare Pages, nur statisch (keine Pages Functions mehr, Ordner `functions/` gibt es nicht) |
| Event-Anmeldungen | Worker `pcf-events` im Ordner `events/` (Cloudflare Workers, D1, Email Sending, Admin hinter Cloudflare Access), Route `/api/events/*` auf derselben Domain. Abschnitt „Events und Anmeldungen“ unten, Details in [`events/README.md`](events/README.md) |
| Kontaktformular | Web3Forms (Access-Key steht öffentlich in `src/components/contactform.astro`, das ist bei Web3Forms so vorgesehen) |
| Mitgliedsantrag | easyVerein: `https://easyverein.com/public/PCFR/applicationform/20109` (die Kennung `PCFR` in der URL ist von easyVerein vorgegeben und bleibt) |
| Logo-Downloads | `/brand`: Dateien und ZIP-Pakete entstehen beim Build (`sharp` rendert die Liga-PNGs aus den SVGs, `fflate` packt die ZIPs) |
| Basis-Template | „Astroship“ von web3templates (GPL-2.0, daher `LICENSE` behalten) |

## Befehle

```bash
npm ci --engine-strict=false   # lokal mit Node 22 nötig, siehe unten
npm run dev                    # http://localhost:4321
npm run build                  # Pflicht-Check vor jedem Commit
npm run preview
```

Worker für die Event-Anmeldungen (eigenes `package.json`, Details in `events/README.md`):

```bash
cd events && npm ci --legacy-peer-deps   # --legacy-peer-deps: npm bricht sonst beim Auflösen ab
npm run db:migrate && npm run dev        # lokale D1, Worker auf :8787; `npm run dev` im Repo leitet /api/events dorthin
npm run typecheck && npm test && npm run test:api   # Pflicht-Check vor jedem Commit, der events/ ändert
```

- `.npmrc` setzt `engine-strict=true`, und `astro` zieht `fontkitten`, das Node ≥ 24.12 verlangt. Mit Node 22 deshalb `--engine-strict=false`; der Build läuft trotzdem. Pakete genauso installieren (`npm install --engine-strict=false …`).
- `.astro/` steht in `.gitignore`, ist aber eingecheckt. Der Build verändert `.astro/content-assets.mjs` und `.astro/content.d.ts`. Diese Änderungen **nicht committen** (`git checkout -- .astro`).

## Aufbau

```
src/
  layouts/Layout.astro        <head> (Titel „Seite | Padel Club Freiburg e.V.“, Beschreibung, OG, Favicons,
                              theme-color, Fonts), Sprunglink, Navbar, <main id="inhalt">, Footer.
                              Props: title (leer = „Willkommen“), description, noindex (interne Seiten).
                              Slot "head" für JSON-LD o. Ä.
  styles/global.css           Tokens (@theme), Basis (Fokusring, Rahmenfarbe), Utilities type-hero, type-banner,
                              type-big-number, type-h2, type-h3, type-body, icon-stroke; Farben für .prose und .faq-answer
  components/
    navbar/navbar.astro       Menü (Array `menuitems`), horizontales Logo, Button „Mitglied werden“, Mobilmenü
    navbar/dropdown.astro     Dropdown für Einträge mit `children`
    footer.astro              dunkler Footer mit Logo (Variante „dunkel“) und Linkspalten (Array `columns`)
    hero.astro                Startseite oben: H1 zweizeilig (Bebas), Text, Buttons, Monogramm assets/hero.svg
                              (nur ab lg/1024 px neben dem Text; darunter ausgeblendet, das Logo steht im Header)
    features.astro            „Unsere Vision“ (6 Punkte, Lucide-Icons auf Lavendel-Kreis), Anker #vision
    cta.astro                 zwei Boxen: „Werde jetzt Mitglied!“ (dunkel, Neon-Button, Spielfeldlinien) und
                              „PCF Liga“ (Lavendel, Eckdaten im Array `ligaFakten`, Link zur Liga-Seite)
    court-lines.astro         Spielfeld-Muster (CI 6), nur auf dunklem Grund
    winter/                   weihnachtliche Motive für dunkle Flächen (Winter-Americano): weihnachts-motiv.astro
                              (Kugeln, eine als Neon-Padelball, Schneeflocken), schneefall.astro, lichterkette.astro,
                              flocke.ts (Pfade für Schneeflocken und Funkelsterne). CI-Farben im Linienstil der
                              Spielfeldlinien; Animationen stehen bei „Bewegung reduzieren“ still
    logos.astro               Partnerlogos (Array `partners`), Anker #partner
    pricing.astro             Card für eine Mitgliedschaft
    contactform.astro         Kontaktformular (Web3Forms), Feld „Worum geht's?“ mit FAQ-Vorschlägen
    faq/faq-item.astro        eine aufklappbare Frage (<details>), optional mit Sprungmarke und „Link kopieren“
    faq/faq-teaser.astro      Block „Noch Fragen?“ auf der Startseite (Fragen-ids im Code)
    marke/logo-card.astro     Card auf /brand: Logo-Vorschau mit Umschalter heller/dunkler Grund und Download-Links
    marke/logo-bild.ts        logoBild(pfad): Datei aus src/assets/logos/ für <Image>
    sectionhead.astro         Seitenkopf der Unterseiten (H1 in Bebas + Beschreibung)
    container.astro           Content-Spalte (max. 1120 px, Rand 16/24 px)
    ui/button-styles.ts       Button-System (primary, secondary, signal) – einzige Quelle für Button-Klassen
    ui/link.astro             Link in Button-Optik (Navigation), Prop `variant`
    ui/button.astro           echter <button> (Aktionen), Prop `variant`
  lib/
    faq.ts                    lädt src/data/faq.yaml, rendert Markdown, prüft doppelte ids; getFaq(), getFragen(ids)
    kontakt-themen.ts         Themen im Kontaktformular und die passenden FAQ-ids
    liga.ts                   LIGA_URL (https://liga.padelclub-freiburg.de) für Menü, Footer und Startseite
    turnier.ts                TURNIER_URL (https://americano.padelclub-freiburg.de, Turnier-App) für den Footer
    marke.ts                  Inhalte von /brand: Logo-Varianten mit Downloads, Schutzraum, Farben (Kopie der Tokens)
    marke-dateien.ts          Download-Dateien von /brand: Logos unverändert, Liga-PNGs (500/1000/2000 px), drei ZIPs
    events-api.ts             Aufrufe an den Worker pcf-events (/api/events) für Anmelde-, Abmelde- und Admin-Seiten
  data/
    faq.yaml                  Häufige Fragen (Kategorien → Fragen, Antworten in Markdown)
    courts.yaml               Courts in der Region (für /faq#courts)
  pages/                      jede Datei = eine Route
    index.astro               /            Hero, Vision, Mitglied- und Liga-Box, „Noch Fragen?“, Partner
    faq.astro                 /faq         Suche, Kategorien, Fragen, Courts, FAQPage-JSON-LD
    contact.astro             /contact     FAQ-Hinweis, Kontaktdaten, Formular (?thema=… wählt Thema vor)
    brand.astro               /brand       Logos & Marke: Vereins- und Liga-Logos zum Download, Regeln, Farben, Schriften
    brand/dateien/[datei].ts  /brand/dateien/<name>  liefert Logo-Dateien und ZIPs aus (beim Build erzeugt)
    mitgliedschaft.astro      /mitgliedschaft  Preise im Array `pricing`
    team.astro                /team        aus Collection `team`
    news.astro                /news        aus Collection `blog`
    blog/[slug].astro         /blog/<slug> einzelner Beitrag (nur veröffentlichte)
    winter-americano.astro    /winter-americano  Anmeldung Winter-Americano 19.12.2026, Plätze per Los, weihnachtliches
                              Design (nur intern geteilt, noindex; Vorlage für neue Eventseiten, „Events und Anmeldungen“)
    abmelden.astro            /abmelden?t=…      Abmelden über den Link aus den Mails (alle Events des Workers)
    admin/events.astro        /admin/events      Admin für Event-Anmeldungen (Cloudflare Access)
    impressum.astro, datenschutz.astro, 404.astro
  content/
    config.ts                 Schemas der Collections blog, team, faq, courts
    blog/*.md                 News-Beiträge, Bilder in blog/pics/
    team/*.md                 Vorstand, Fotos daneben, Reihenfolge über `order`
  assets/
    logos/                    Logo-Paket PCF-Logos (SVG = offizielle Logo-Dateien, PNG), siehe LIESMICH.txt
    logos/liga/               Liga-Logo-Set als SVG (10 Varianten aus dem Canvas „PCF Liga – Logo-Set“) + LIESMICH.txt
    hero.svg                  Monogramm für die Startseite
    partner/                  Partnerlogos
  utils/all.js                getFormattedDate() → „5. Juli 2026“
public/                       wird 1:1 ausgeliefert
  favicon.svg, favicon-32.png, apple-touch-icon.png, opengraph.jpg (1200 × 630), robots.txt
  fonts/                      OFL-Lizenztexte für Inter und Bebas Neue
  logo-pcf.png                Logo für das Glücksrad
  gluecksrad/tombola.html     Glücksrad für die Tombola (eigenständig, eigenes CSS und eigene Schriften)
events/                       Worker „pcf-events“ für Event-Anmeldungen (eigenes package.json, README.md dort)
  wrangler.jsonc              Bindings (DB, MAIL, REGISTER_LIMITER), Route /api/events/*, Cron, Access-Werte, D1-ID
  migrations/                 D1-Schema (registration, event_state, mail_outbox, audit_log)
  src/config/                 ein Event je Datei (winter-americano-2026.ts), events.ts (Liste), dev-events.ts (nur lokal)
  src/registrations.ts        anmelden, abmelden, nachrücken, losen, veröffentlichen, Admin-Aktionen
  src/domain/                 reine Logik: Phasen, Losung, Prüfung der Eingaben
  src/mail/                   Vorlagen (Du-Form, CI-Farben), Provider (Email Sending, lokal Konsole), Outbox
  src/admin/access.ts         Prüfung des Cloudflare-Access-JWT
  src/rpc.ts                  RPC EventsRpc für die Turnier-App (Service Binding, nur lesen, ohne Kontaktdaten)
  src/retention.ts            Speicherfristen (täglicher Cron)
  test/                       Unit-Tests (vitest), API-Integrationstest gegen wrangler dev
.github/workflows/events-worker.yml   Tests bei PR, Migrationen + Deploy des Workers bei Push auf main
docs/ci-guide.md              CI-Guide (Quelle der Wahrheit für Design)
```

### Inhalte pflegen

- **Häufige Fragen:** `src/data/faq.yaml`. Anleitung steht oben in der Datei. Jede Frage hat eine feste `id` (Link `/faq#id`), Antworten in Markdown. Links auf andere Fragen als `/faq#id`, auf Courts als `/faq#courts`, aufs Formular mit Thema als `/contact?thema=training`. Doppelte ids, fehlende Felder oder kaputtes YAML brechen den Build ab. Den „Stand“ oben auf der Seite in `src/pages/faq.astro` (Konstante `STAND`) mitpflegen. Welche Fragen auf der Startseite und im Kontaktformular erscheinen, steht in `faq-teaser.astro`, `contact.astro` und `lib/kontakt-themen.ts`.
- **Courts:** `src/data/courts.yaml`. Ohne `whatsapp` wird kein WhatsApp-Link angezeigt.
- **News-Beitrag:** neue Datei in `src/content/blog/`. Pflicht-Frontmatter: `draft`, `title`, `snippet`, `image: { src, alt }`, `publishDate` (`"YYYY-MM-DD HH:mm"`), `author`, `category`, `tags`. Sichtbar (Liste und eigene Seite) nur mit `draft: false` und `publishDate` in der Vergangenheit (zum Build-Zeitpunkt).
- **Vorstand/Team:** Datei in `src/content/team/` mit `draft`, `order`, `name`, `title`, `avatar: { src, alt }`, `publishDate`.
- **Menü:** Array `menuitems` in `src/components/navbar/navbar.astro` (externe Links mit `external: true` bekommen ein Pfeil-Icon; der Platz bei 1024 px ist knapp, vor neuen Einträgen dort prüfen); Footer-Links im Array `columns` in `footer.astro` (Spalte „Verein“ verlinkt auch die Turnier-App, `lib/turnier.ts`).
- **PCF Liga:** eigene Seite auf liga.padelclub-freiburg.de. Auf der Vereinsseite: Menüpunkt, Footer-Link, Box auf der Startseite (`cta.astro`) und FAQ-Frage `pcf-liga`. Ändern sich Eckdaten der Liga (Kosten, Start, Format), Box und FAQ mitpflegen. Das Liga-Logo darf nicht auf Lavendel stehen (CI 10.2), dort nur einfarbig Anthrazit.
- **Mitgliedsbeiträge:** Array `pricing` in `src/pages/mitgliedschaft.astro`. Beiträge stehen auch in der FAQ (`beitrag`) und in der Seitenbeschreibung – mitändern.
- **Logos & Marke (`/brand`):** Logo-Dateien liegen nur in `src/assets/logos/` (Verein) und `src/assets/logos/liga/` (Liga); jede Datei dort wird automatisch unter `/brand/dateien/<name>` und im passenden ZIP ausgeliefert, Liga-SVGs zusätzlich als PNG in 500/1000/2000 px. Was auf der Seite steht (Varianten, Texte, Mindestgrößen, Farben), steht in `src/lib/marke.ts`. Verlinkt die Seite eine Datei, die es nicht gibt, bricht der Build ab. Geänderte Logo-Dateien unter gleichem Namen ablegen, dann sind Seite und ZIPs automatisch aktuell; `LIESMICH.txt` im jeweiligen Ordner mitpflegen. Farben in `marke.ts` bei Änderungen am `@theme`-Block mitpflegen. Footer-Link „Logos & Marke“, Kontaktthema `logos`.
- **Partnerlogos:** SVG nach `src/assets/partner/`, Eintrag im Array `partners` in `src/components/logos.astro`.
- **Events mit Anmeldung:** Checkliste unter „Events und Anmeldungen“.
- **Datenschutzerklärung:** `src/pages/datenschutz.astro` (Sie-Form, Konstante `STAND`). Bei neuen Diensten, Formularen, Einbettungen oder Speicherfristen mitpflegen. Die Fristen der Event-Anmeldungen setzt der Worker in `events/src/retention.ts` automatisch um; beide Stellen müssen zusammenpassen. Die Liga hat einen eigenen, ergänzenden Hinweis (liga.padelclub-freiburg.de/datenschutz).

## Events und Anmeldungen (Worker `pcf-events`)

Alle Anmeldungen zu Vereins-Events laufen über den Worker in `events/`. Die früheren Eventseiten (Americano und One-Point-Challenge im Juli 2026 mit Pages Functions, Google Sheets, Resend und Stripe) sind entfernt; Vorlagen für Stripe und easyVerein stehen in der PCF Liga (siehe `events/README.md`, „Erweitern“).

**Architektur**

- **Auslieferung:** Cloudflare Pages liefert die Website statisch aus. Der Worker hängt per Route an `www.padelclub-freiburg.de/api/events/*` (und ohne www) und übernimmt nur diese Pfade. Gleiche Domain, deshalb kein CORS.
- **Warum ein Worker:** Pages Functions können weder das Mail-Binding (`send_email`) noch Cron-Trigger (geprüft in der Pages-Konfiguration von wrangler).
- **Daten:** D1 `pcf-events` (Jurisdiction EU, ID in `events/wrangler.jsonc`). Tabellen `registration`, `event_state`, `mail_outbox`, `audit_log` (Schema und Robustheit: `events/README.md`). Die Events selbst sind Konfiguration im Code (`events/src/config/`, eine Datei je Event). Alte Event-Dateien **nie löschen**, sonst verschwinden deren Anmeldungen aus dem Admin.
- **Modi:** `lottery` (Anmeldung bis Anmeldeschluss, Admin setzt Personen, lost und veröffentlicht; erst dann Ergebnis-Mails) und `first_come` (Plätze nach Reihenfolge). Beide mit Warteliste und automatischem Nachrücken samt Mail. Abmelden per Link (`/abmelden?t=…`, erst per Klick) bis zur Abmeldefrist. **Nachmelden** über persönliche Einladungslinks aus dem Admin (`?einladung=…`, einmal gültig, bis zur Abmeldefrist, Platz sofort, solange frei; `events/README.md`, „Einladungen“).
- **Mails:** Cloudflare Email Sending, Binding `MAIL`, Absender nur `info@padelclub-freiburg.de` (Antworten landen im Postfach). Die Domain ist für Email Sending eingerichtet (über die Liga). Tageslimit 800 Mails fürs ganze Cloudflare-Konto, Liga und Events zusammen. Versand über die Outbox in D1: gerendert erst beim Versand, Wiederholung per Cron alle 5 Minuten, Status im Admin.
- **Admin:** `/admin/events` (Seite auf Pages) und `/api/events/admin/*` (Worker) stehen hinter **einer** Cloudflare-Access-Anwendung „PCF Events Admin“ (Typ „Public DNS“/self-hosted, Policy „Allow“ mit den Mail-Adressen von Fabio und Dino, Login per Einmalcode, Team-Domain `dawn-meadow-1268.cloudflareaccess.com`, AUD in `wrangler.jsonc`). Der Worker prüft das Access-JWT selbst; optional schränkt das Worker-Secret `ADMIN_EMAILS` zusätzlich ein. Admin immer mit `www` aufrufen.
- **Speicherfristen:** täglicher Cron 2:30 UTC (`events/src/retention.ts`): Anmeldungen und Änderungsprotokoll 5 Jahre nach der Anmeldung, Einladungen 5 Jahre nach dem Erstellen, erledigte Mails nach 90 Tagen. Muss zur Datenschutzerklärung (Abschnitt 5) passen.
- **Turnier-App:** Der Worker `pcf-americano` (Repo `padelclubFreiburg/Americano-App`, americano.padelclub-freiburg.de) liest Events und Anmeldungen per Service Binding über `EventsRpc` (`events/src/rpc.ts`): Name, Geschlecht, Level, Status, Rang, keine Kontaktdaten. Ändert sich der Vertrag, dort `src/shared/events.ts` mitziehen. Die Datenschutzerklärung beschreibt die Turnier-App in Abschnitt 5 (Speicherfrist 5 Jahre nach dem Turniertag, Live-Ansicht).
- **Schutz:** Origin-Prüfung bei allen POST-Anfragen, Rate-Limit 10 Anmeldungen pro Minute und IP, Honeypot-Feld `website`.

**Neues Event anlegen (Checkliste)**

1. `events/src/config/<id>.ts` nach dem Vorbild von `winter-americano-2026.ts` anlegen und in `events/src/config/events.ts` eintragen. Fristen als ISO-Zeit mit Zeitzone (`2026-12-11T23:59:59+01:00`). Die `id` nie ändern, sobald es Anmeldungen gibt. Mail-Texte ohne Artikel vor dem Event-Namen.
2. Anmeldeseite `src/pages/<pfad>.astro` nach dem Vorbild von `winter-americano.astro` (`EVENT_ID`, Texte; Plätze und Fristen auf der Seite müssen zur Konfiguration passen). Nur intern geteilt: `noindex` am Layout und Pfad in `NICHT_IN_SITEMAP` (`astro.config.mjs`).
3. Neue Formularfelder: in `extra` (JSON) speichern, `validateRegistration` (`events/src/domain/validate.ts`) und die Prüfung auf der Seite erweitern, Datenschutzerklärung prüfen. Neue Status, Bezahlung, Teams oder Kategorien brauchen eine Migration (`events/README.md`, „Erweitern“).
4. Prüfen: `cd events && npm run typecheck && npm test && npm run test:api`, dazu `npm run build` und Screenshots (Desktop 1280 px, Mobil 390 px).
5. PR eröffnen. Fabio mergt; der Workflow „Events-Worker“ testet, wendet Migrationen an und deployt, Pages baut die Seite. Danach `https://www.padelclub-freiburg.de/api/events/health` prüfen (Version = Merge-Commit).
6. Fabio testet mit eigener Adresse (anmelden, Mail, abmelden), erst dann wird der Link geteilt.

**Deployment, Zugänge, was Claude Code prüfen kann**

- Claude Code hat **keinen Cloudflare-Zugang**. Deployt wird nur über `.github/workflows/events-worker.yml`: bei PRs Tests, bei Push auf `main` Migrationen, Deploy und Smoke-Test. Repo-Secrets (setzt Fabio): `CLOUDFLARE_API_TOKEN` (Workers Scripts Edit, D1 Edit, Account Settings Read, Zone Workers Routes Edit) und `CLOUDFLARE_ACCOUNT_ID`. Dashboard-Aufgaben (D1 anlegen, Access, Secrets) macht Fabio; Claude liefert dafür eine Schritt-für-Schritt-Anleitung.
- Aus der Cloud-Sitzung erreichbar: `https://www.padelclub-freiburg.de/api/events/health` und `/api/events/<id>/status`. `/api/events/admin/*` antwortet mit 302 auf den Access-Login (richtig so; der Parameter `kid` dieser Weiterleitung ist der AUD). Gesperrt: `*.cloudflareaccess.com`, `developers.cloudflare.com`, Actions-Pfade über `gh api`. CI-Status über `gh api repos/padelclubFreiburg/vereinswebsite/commits/<sha>/check-runs`.
- Infrastruktur-Wissen (Cloudflare-Konto, Email Sending, D1, Deploy-Muster, ADRs): Repo `padelclubFreiburg/pcf-liga`, `docs/setup-anleitung.md` und `docs/decisions/`.

**Lokal entwickeln (Stolpersteine)**

- In `events/` immer `npm ci --legacy-peer-deps`, sonst bricht npm beim Auflösen ab.
- `npm run dev` im Repo-Ordner leitet `/api/events` an den Worker auf Port 8787 weiter (Vite-Proxy in `astro.config.mjs`). `astro preview` leitet **nicht** weiter.
- Lokal: Mails stehen in der Konsole (Marker `[pcf-events-mail]`), der Admin ist ohne Access offen (`dev@localhost`), die Test-Events aus `events/src/config/dev-events.ts` sind aktiv, die Uhr lässt sich mit dem Header `X-Test-Now` verstellen (in production ignoriert).
- Gestaltung: Eventseiten nutzen das Astro-Layout und die Komponenten der Website. Für winterliche Events gibt es `src/components/winter/` (statt der Spielfeldlinien im Hero).

**Entscheidungen (Dezember 2026, Fabio)**

- Eigener Worker statt Pages Functions oder Liga-App, wiederverwendbar für weitere Events und erweiterbar (z. B. Bezahlung).
- Admin über Cloudflare Access statt eigenem Login wie in der Liga (nur wenige Admins, Teilnehmende brauchen keinen Login).
- Priorisieren bei der Losung über „gesetzt“; Nachrücken sofort fest (keine Einladung mit Frist).
- Keine Foto-Einwilligung im Formular: Die Einwilligung kommt über den Mitgliedsantrag (Datenschutzerklärung, Abschnitt 8).
- Speicherfrist 5 Jahre. In der Datenschutzerklärung stehen weder Google Sheets noch Resend.

## Design-Regeln (Kurzfassung aus dem CI-Guide)

Ausführlich und verbindlich in [`docs/ci-guide.md`](docs/ci-guide.md). Das Wichtigste:

- **Farben nach Funktion:** Lavendel `#CEA8F0` (`primary`) nur für Flächen, Icon-Kreise, Logo, **nie als Text oder Icon auf Weiß**. Links und Text-Akzente in Lavendel Dark `#6F42A8` (`primary-dark`). Text und Primär-Button Anthrazit `#1F1F1F` (`neutraldark`), Sekundärtext Textgrau `#55505C` (`text-muted`). Neon `#C8F000` (`signal`) nur auf dunklem Grund (Text darauf Anthrazit). Petrol `#0F4C5C` (`secondary`) für große Flächen und Info. Waldgrün ist gestrichen.
- **Tokens:** nur die Tailwind-Klassen aus dem `@theme`-Block nutzen (`text-primary-dark`, `bg-neutraldark`, `text-text-muted`, `border-border`, `border-field-border`, `bg-signal`, `bg-primary-tint`, `bg-neutrallight`, `text-danger` …), keine `slate-`/`gray-`/`blue-`-Farben. Maße: `min-h-touch`/`size-touch` (44 px), `max-w-content`, `rounded-sm` (4 px), `rounded-lg` (8 px).
- **Schrift:** Inter für alles. Bebas Neue (`type-hero`, `type-banner`, `type-big-number`) nur für H1/Seitentitel, Banner-Überschriften und einzelne große Zahlen, nie für Überschriften mit mehr als etwa fünf Wörtern (Beitragstitel sind deshalb Inter). H2 `type-h2` (Inter 700), H3 `type-h3` (Inter 600), Fließtext `type-body`. Unter 16 px nur Badges (14 px).
- **Buttons:** immer über `ui/link.astro` bzw. `ui/button.astro` mit `variant` = `primary` (Anthrazit, Hover Lavendel Dark), `secondary` (Rahmen, Hover Lavendel Tint) oder `signal` (Neon, nur auf dunklem Grund). Je Bereich ein Primär-Button. Fokusring kommt global aus `global.css`; dunkle Bereiche bekommen die Klasse `on-dark` (Fokusring Lavendel).
- **Komponenten:** Cards Hellgrau, 1 px Rand `border-border`, `rounded-lg`, `p-6`, kein Schatten. Badges `bg-primary-tint text-primary-dark text-sm font-semibold px-3 py-1 rounded-sm`. Hinweisbox weiß mit 1 px Rand und 4 px Statuslinie links (`border-l-4 border-l-secondary|success|warning|danger`) und Statuswort („Info:“, „Fehler:“ …). Formularfelder mit sichtbarem Label, Rand `border-field-border`, Fehler rot mit „Fehler:“ und `aria-invalid`.
- **Icons:** Lucide über `<Icon name="lucide:…" class="icon-stroke size-6" aria-hidden="true" />` (1,75 px Strich). Auf Lavendel-Kreis in Anthrazit.
- **Logo:** Vereinslogo ist Artwork, nie nachsetzen. Header: `pcf-logo-horizontal-hell-transparent.png`, Footer: `…-dunkel-transparent.png` (über `astro:assets` mit `densities={[1, 2]}`, nie größer als die Pixelhöhe). Favicon: Monogramm. `theme-color` `#1F1F1F`. Das Liga-Logo gehört nur auf Liga-Seiten.
- **Namen:** „Padel Club Freiburg e.V.“, kurz „PCF“, nie „PCFR“. Footer „© Jahr Padel Club Freiburg e.V.“. Seitentitel ohne Doppelung (Layout hängt den Vereinsnamen an).

## Arbeitsweise

1. Diese Datei und bei Design-Themen den CI-Guide lesen.
2. Änderungen klein halten, bestehende Komponenten wiederverwenden statt neue Stile zu erfinden.
3. `npm run build` muss fehlerfrei durchlaufen. Bei sichtbaren Änderungen Screenshots (Desktop 1280 px, Mobil 390 px) prüfen, auch auf waagerechtes Scrollen.
4. `.astro/`-Änderungen aus dem Build verwerfen, dann committen.
5. Texte auf Deutsch, Du-Form, aktiv und kurz („Melde dich an“ statt „Die Anmeldung erfolgt über“).
6. Beim Testen des Kontaktformulars nie echt absenden (Web3Forms schickt sonst eine Mail an den Verein); im Browser-Test die Anfrage abfangen.
7. Änderungen an `events/`: `npm run typecheck && npm test && npm run test:api` müssen grün sein. Nie direkt deployen; alles geht per PR, Fabio mergt.
8. Rechtstexte (Datenschutz, Impressum) in Sie-Form; neue Dienste, Formulare oder Fristen dort im selben PR nachtragen und auf die Prüfung durch den Vorstand hinweisen.

## Stand und offene Punkte

- **Rebranding nach CI-Guide v1.4:** umgesetzt (November 2026). Die Abschnitte „Vorschlag 1.2/1.3“ im Guide sind vom Vorstand noch zu bestätigen.
- **Seite `/brand`:** umgesetzt (November 2026), ohne Abschnitt zu Partnerlogos (Regel dafür fehlt im CI-Guide, Vorstand). Druckfarben (CMYK, Pantone) sind noch nicht festgelegt. Die SVGs von Liga-Logo und horizontalem Liga-Logo haben einen um den Überhang von C und G erweiterten Bildausschnitt; im Canvas „PCF Liga – Logo-Set“ ist das noch nicht nachgezogen.
- **FAQ-Seite `/faq`:** umgesetzt. Quelle: FAQ-PDF des Vereins, Stand September 2026 (gegendert, Überschneidungen zusammengelegt).
- **Logos:** Die aus den PNGs nachgezeichneten SVGs sind die offiziellen Logo-Dateien des Vereins (CI-Guide 1.5), weitere Vektordateien kommen nicht. Es fehlt nur noch die einfarbige Variante in Anthrazit (CI-Guide 12).
- **Datenschutzerklärung:** überarbeitet (Dezember 2026): Event-Anmeldungen über den Worker (Cloudflare D1, Email Sending, Access), Veranstaltungen mit Gebühr (Stripe, Mitgliedsprüfung über easyVerein), Verweis auf den Liga-Hinweis, externe Links, Cookies nach TDDDG, vollständige Betroffenenrechte, Speicherfristen. Vom Vorstand zu prüfen: Gesamttext, Anbieterangaben zu Web3Forms.
- **Alte Eventseiten entfernt** (Dezember 2026): `public/anmeldung.html`, `public/one-game-challenge.html` samt Erfolgsseiten, alle Pages Functions (`functions/`), ungenutzte Logos und `InterVariable.woff2`. Offen für Fabio: in Cloudflare Pages die alten Variablen und Bindings löschen (`CAPACITY_KV`, `STRIPE_*`, `ONE_GAME_*`, `RESEND_API_KEY`, `CONFIRMATION_BCC`, `EASYVEREIN_API_KEY`, `GOOGLE_*`), die Schlüssel dazu bei Stripe, Resend und Google widerrufen und die Stripe-Webhooks auf `/api/stripe-webhook` und `/api/one-game/webhook` deaktivieren.
- **Turnier-App (Dezember 2026):** RPC `EventsRpc` für den Import der Anmeldungen, Abschnitt in der Datenschutzerklärung (vom Vorstand zu prüfen: Live-Ansicht mit Namen, Rechtsgrundlage berechtigtes Interesse).
- **Einladungen zum Nachmelden (12.12.2026, Fabio):** Einladungslink je Person, einmal gültig, Person ist direkt dabei, solange ein Platz frei ist (sonst Warteliste), gültig bis zur Abmeldefrist. Anlass: Winter-Americano nach der Losung mit 23 von 36 Plätzen belegt.
- **Winter-Americano (19.12.2026):** live seit 7.12.2026 (Worker `pcf-events`, D1 `pcf-events` in der EU, Cloudflare Access für den Admin). Anmeldung bis 11.12., Losung am 12.12. Test mit echter Adresse erfolgreich (7.12.2026). Speicherfrist 5 Jahre, automatisch gelöscht. Weihnachtliches Design (Dezember 2026). Offen: optional Worker-Secret `ADMIN_EMAILS`; nach dem Anmeldeschluss Losung und Veröffentlichung im Admin (Fabio).
- **Hauptüberschrift Startseite:** ab Tablet zweizeilig; auf dem Handy dreizeilig, weil die Display-Schrift laut CI mobil mindestens 60 px groß ist (unter 390 px Breite skaliert sie leicht herunter).
