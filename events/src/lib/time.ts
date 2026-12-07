/** Zeiten: gespeichert als UTC-ISO, angezeigt in Europe/Berlin. */

export const iso = (d: Date): string => d.toISOString();

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

/** z. B. „Fr, 11.12.2026, 23:59 Uhr“ */
export function formatBerlin(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const datum = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
  const zeit = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
  return `${datum}, ${zeit} Uhr`;
}

export function yearBerlin(d: Date): string {
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", year: "numeric" }).format(d);
}
