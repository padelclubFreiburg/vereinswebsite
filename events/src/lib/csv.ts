/**
 * CSV für Excel und Google Sheets: Semikolon, UTF-8 mit BOM, deutsche Spaltennamen.
 * Werte, die mit = + - @ beginnen, werden entschärft (Formel-Injection). Telefonnummern wie
 * „+49 171 …“ kommen als ="…" hinein, damit Excel sie als Text zeigt statt als Formel.
 */
const COLUMNS: [key: string, label: string, format?: (v: unknown) => string][] = [
  ["status", "Status", (v) => STATUS_LABEL[String(v)] ?? String(v)],
  ["seeded", "Gesetzt", (v) => (v === 1 ? "ja" : "")],
  ["rank", "Rang"],
  ["first_name", "Vorname"],
  ["last_name", "Nachname"],
  ["email", "E-Mail"],
  ["phone", "Mobil"],
  ["gender", "Geschlecht"],
  ["level", "Playtomic-Level", (v) => (v === null || v === undefined ? "" : String(v).replace(".", ","))],
  ["note", "Anmerkung"],
  ["photo_consent", "Fotos OK", (v) => (v === 1 ? "ja" : "nein")],
  ["admin_note", "Admin-Notiz"],
  ["created_at", "Angemeldet (UTC)"],
  ["status_changed_at", "Status geändert (UTC)"],
];

export const STATUS_LABEL: Record<string, string> = {
  registered: "Im Lostopf",
  confirmed: "Dabei",
  waitlist: "Warteliste",
  cancelled: "Abgemeldet",
  excluded: "Ausgeschlossen",
};

function cell(value: string): string {
  let v = value;
  if (/^[+\d\s()/-]+$/.test(v) && /\d/.test(v) && /^[+-]/.test(v)) {
    v = `="${v}"`;
  } else if (/^[=+\-@\t\r]/.test(v)) {
    v = `'${v}`;
  }
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  const lines = [COLUMNS.map(([, label]) => cell(label)).join(";")];
  for (const row of rows) {
    lines.push(
      COLUMNS.map(([key, , format]) => {
        const raw = row[key];
        return cell(format ? format(raw) : raw === null || raw === undefined ? "" : String(raw));
      }).join(";"),
    );
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}
