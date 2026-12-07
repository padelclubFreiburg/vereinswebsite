/** Zufall nur aus crypto.getRandomValues: für Tokens und für die Losung. */

export function newId(): string {
  return crypto.randomUUID();
}

/** Geheimer Teil des Abmeldelinks: 24 Zufallsbytes, base64url (32 Zeichen). */
export function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Gleichverteilte Zufallszahl in [0, maxExclusive) ohne Modulo-Verzerrung. */
export function randomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 0x100000000) {
    throw new RangeError("maxExclusive außerhalb des Bereichs");
  }
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(buf);
    value = buf[0]!;
  } while (value >= limit);
  return value % maxExclusive;
}

/** Fisher-Yates-Mischen, gibt eine neue Liste zurück. */
export function shuffle<T>(items: readonly T[], rand: (maxExclusive: number) => number = randomInt): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
