import { shuffle } from "../lib/crypto";
import { AppError } from "../lib/errors";

export interface DrawEntry {
  id: string;
  seeded: boolean;
  createdAt: string;
}

export interface DrawResult {
  id: string;
  rank: number;
  status: "confirmed" | "waitlist";
}

const byCreated = (a: DrawEntry, b: DrawEntry) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/**
 * Losung: Gesetzte bekommen zuerst einen Platz (untereinander nach Anmeldezeit), alle anderen
 * werden zufällig gemischt. Die ersten `capacity` sind dabei, der Rest bildet in dieser
 * Reihenfolge die Warteliste.
 */
export function draw(
  entries: readonly DrawEntry[],
  capacity: number,
  mix: <T>(items: readonly T[]) => T[] = shuffle,
): DrawResult[] {
  const seeded = entries.filter((e) => e.seeded).sort(byCreated);
  if (seeded.length > capacity) {
    throw new AppError(
      409,
      `Es sind ${seeded.length} Personen gesetzt, aber es gibt nur ${capacity} Plätze. Nimm bei einigen „gesetzt“ zurück.`,
    );
  }
  // Vor dem Mischen sortieren, damit das Ergebnis nur vom Zufall abhängt, nicht von der Reihenfolge aus der DB.
  const others = mix(entries.filter((e) => !e.seeded).sort(byCreated));
  return [...seeded, ...others].map((e, i) => ({
    id: e.id,
    rank: i + 1,
    status: i < capacity ? "confirmed" : "waitlist",
  }));
}
