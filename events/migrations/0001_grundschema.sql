-- Grundschema für Event-Anmeldungen (events/README.md).
-- Zeiten stehen als UTC-ISO-Text (z. B. 2026-12-07T14:00:00.000Z).
-- Die Events selbst (Name, Plätze, Fristen) stehen im Code (src/config/), hier nur ihre id.

-- Eine Anmeldung zu einem Event.
-- status:
--   registered  angemeldet, wartet auf die Losung (nur Modus "lottery")
--   confirmed   hat einen Platz
--   waitlist    auf der Warteliste, Reihenfolge über rank
--   cancelled   selbst abgemeldet oder vom Admin abgemeldet
--   excluded    vom Admin ausgeschlossen (z. B. kein Mitglied)
CREATE TABLE registration (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('registered', 'confirmed', 'waitlist', 'cancelled', 'excluded')),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  gender TEXT,
  level REAL,
  note TEXT,
  photo_consent INTEGER NOT NULL DEFAULT 0,
  -- weitere Felder je Event als JSON, damit neue Formulare keine Migration brauchen
  extra TEXT NOT NULL DEFAULT '{}',
  -- vom Admin gesetzt: bekommt bei der Losung vor allen anderen einen Platz
  seeded INTEGER NOT NULL DEFAULT 0,
  -- Reihenfolge für Plätze und Warteliste: Losreihenfolge (lottery) bzw. Anmeldereihenfolge (first_come)
  rank INTEGER,
  -- geheimer Teil des Abmeldelinks
  cancel_token TEXT NOT NULL UNIQUE,
  admin_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status_changed_at TEXT NOT NULL
);

CREATE INDEX registration_event_status ON registration (event_id, status);

-- Je Event nur eine aktive Anmeldung pro E-Mail-Adresse
CREATE UNIQUE INDEX registration_event_email_active ON registration (event_id, email)
  WHERE status NOT IN ('cancelled', 'excluded');

-- Zustand eines Events, der sich zur Laufzeit ändert (Losung, Veröffentlichung).
CREATE TABLE event_state (
  event_id TEXT PRIMARY KEY,
  drawn_at TEXT,
  drawn_by TEXT,
  published_at TEXT,
  published_by TEXT,
  updated_at TEXT NOT NULL
);

-- Mails gehen über diese Outbox: erst speichern, dann senden, bei Fehlern später erneut.
-- dedupe_key verhindert doppelte Mails (z. B. zweimal "Du bist dabei").
-- Gerendert wird erst beim Senden. Passt der Status der Anmeldung dann nicht mehr zur Mail
-- (z. B. „Warteliste“, aber schon nachgerückt), wird sie übersprungen (skipped).
CREATE TABLE mail_outbox (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  event_id TEXT NOT NULL,
  registration_id TEXT,
  template TEXT NOT NULL,
  recipient TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  locked_until TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE INDEX mail_outbox_due ON mail_outbox (status, next_attempt_at);

-- Wer hat wann was geändert (Admin-Aktionen, Abmeldungen, Losung).
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  registration_id TEXT,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX audit_log_event ON audit_log (event_id, created_at);
