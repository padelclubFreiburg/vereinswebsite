/**
 * Ein Event ist eine Konfiguration im Code (eine Datei je Event in src/config/), die Anmeldungen
 * stehen in D1. Neues Event: Datei anlegen, in events.ts eintragen, Anmeldeseite auf der Website
 * bauen (README.md, „Neues Event“).
 */

/**
 * lottery:     Anmeldung bis zum Anmeldeschluss, danach Losung durch den Admin (Gesetzte zuerst),
 *              Veröffentlichung per Mail, danach Nachrücken in Losreihenfolge.
 * first_come:  Plätze nach Reihenfolge der Anmeldung, danach Warteliste mit Nachrücken.
 */
export type EventMode = "lottery" | "first_come";

export interface EventConfig {
  /** Teil der URL (/api/events/<id>/…) und Schlüssel in der Datenbank. Nie ändern, sobald es Anmeldungen gibt. */
  id: string;
  name: string;
  mode: EventMode;
  capacity: number;
  /** ISO-Zeit mit Offset. Ohne Angabe ist die Anmeldung sofort offen. */
  registrationOpensAt?: string;
  /** ISO-Zeit mit Offset, z. B. 2026-12-11T23:59:59+01:00 */
  registrationClosesAt: string;
  /** Bis dahin geht die Abmeldung per Link, danach nur über die Kontaktpersonen. */
  cancellationDeadline: string;
  /** Pfad der Anmeldeseite auf der Website, z. B. /winter-americano */
  pagePath: string;
  /** Texte für die Mails (Du-Form) */
  texts: {
    /** z. B. „Samstag, 19.12.2026“ */
    date: string;
    /** Ablauf in einer Zeile */
    schedule: string;
    location: string;
    /** Spielformat in ein, zwei Sätzen */
    format: string;
    /** Was mitbringen, ohne Punkt am Ende */
    bring?: string;
    /** Wen man bei Fragen anschreibt, z. B. „Fabio oder Dino in der WhatsApp-Community“ */
    contact: string;
    /** Nur Modus lottery: wann das Ergebnis kommt, z. B. „am Samstag, 12.12.“ */
    resultDate?: string;
  };
}
