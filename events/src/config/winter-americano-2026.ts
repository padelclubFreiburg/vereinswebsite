import type { EventConfig } from "./types";

/**
 * Winter-Americano am 19.12.2026 bei Padel2Leon in Kenzingen. Nur für Mitglieder, kostenlos.
 * Anmeldung bis Fr, 11.12., 23:59 Uhr, Losung und Ergebnis-Mails am Sa, 12.12. (Admin).
 * Anmeldeseite: src/pages/winter-americano.astro
 */
export const winterAmericano2026: EventConfig = {
  id: "winter-americano-2026",
  name: "Winter-Americano 2026",
  mode: "lottery",
  capacity: 36,
  registrationClosesAt: "2026-12-11T23:59:59+01:00",
  cancellationDeadline: "2026-12-17T23:59:59+01:00",
  pagePath: "/winter-americano",
  texts: {
    date: "Samstag, 19.12.2026",
    schedule: "Check-in ab 9:30 Uhr · Spielzeit 10:00–13:00 Uhr · Siegerehrung und Ausklang ab 13:00 Uhr",
    location: "Padel2Leon, Kenzingen",
    format:
      "Gespielt wird in festen Gruppen nach Niveau: 5 Matches à 12 Minuten mit wechselnden Partner:innen. Deine Gruppe erfährst du vor dem Turnier.",
    bring: "Schläger, Padel- oder Hallenschuhe und warme Kleidung für die Pausen",
    contact: "Fabio oder Dino in der WhatsApp-Community",
    resultDate: "am Samstag, 12.12.",
  },
};
