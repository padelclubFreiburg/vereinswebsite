-- Persönliche Einladungen zum Nachmelden (README.md, „Einladungen“).
-- Der Admin erzeugt je Person einen Link (?einladung=<token>). Er öffnet das Anmeldeformular auch
-- nach Anmeldeschluss, gilt für genau eine Anmeldung und läuft zur Abmeldefrist des Events ab.
-- status:
--   open      noch nicht eingelöst (abgelaufen, wenn expires_at vorbei ist)
--   used      eingelöst, registration_id zeigt auf die Anmeldung
--   revoked   vom Admin zurückgezogen
CREATE TABLE invitation (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  -- geheimer Teil des Links
  token TEXT NOT NULL UNIQUE,
  -- interne Notiz des Admins, z. B. „für Anna“ (nur im Admin sichtbar)
  label TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'used', 'revoked')),
  expires_at TEXT NOT NULL,
  registration_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT,
  revoked_by TEXT,
  revoked_at TEXT
);

CREATE INDEX invitation_event ON invitation (event_id, created_at);
