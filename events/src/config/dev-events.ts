import type { EventConfig } from "./types";

/**
 * Test-Events, nur lokal und in Tests (nie in production, siehe eventsFor). Damit lassen sich
 * beide Modi durchspielen, ohne ein echtes Event anzufassen. Anmeldeschluss weit in der Zukunft;
 * andere Zeitpunkte setzen Tests über den Header X-Test-Now.
 */
export const DEV_EVENTS: readonly EventConfig[] = [
  {
    id: "test-reihenfolge",
    name: "Test-Americano (Reihenfolge)",
    mode: "first_come",
    capacity: 3,
    registrationClosesAt: "2099-12-31T23:59:59+01:00",
    cancellationDeadline: "2099-12-31T23:59:59+01:00",
    pagePath: "/winter-americano",
    texts: {
      date: "Samstag, 1.1.2099",
      schedule: "Spielzeit 10:00–12:00 Uhr",
      location: "Testplatz",
      format: "Testformat.",
      contact: "das Test-Team",
    },
  },
  {
    // Für den Test gleichzeitiger Anmeldungen: Es dürfen nie mehr als 5 einen Platz bekommen.
    id: "test-ansturm",
    name: "Test-Americano (Ansturm)",
    mode: "first_come",
    capacity: 5,
    registrationClosesAt: "2099-12-31T23:59:59+01:00",
    cancellationDeadline: "2099-12-31T23:59:59+01:00",
    pagePath: "/winter-americano",
    texts: {
      date: "Samstag, 1.1.2099",
      schedule: "Spielzeit 10:00–12:00 Uhr",
      location: "Testplatz",
      format: "Testformat.",
      contact: "das Test-Team",
    },
  },
];
