// Aufrufe an den Worker „pcf-events“ (Ordner events/, README dort) für Anmelde-, Abmelde- und
// Admin-Seiten. Der Worker hängt in production an /api/events/* derselben Domain, lokal leitet
// der Astro-Dev-Server /api/events an wrangler dev weiter (astro.config.mjs).

export type ApiOk<T> = { ok: true } & T;
export type ApiFail = { ok: false; error: string; fields?: Record<string, string>; status?: number };
export type ApiResult<T> = ApiOk<T> | ApiFail;

export async function api<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`/api/events${path}`, {
      method: init.method ?? "GET",
      headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: "Die Verbindung hat nicht geklappt. Prüf deine Internetverbindung und versuch es noch einmal." };
  }
  const data = await res.json().catch(() => null);
  if (data && typeof data === "object" && "ok" in data) return { ...(data as ApiResult<T>), ...(data.ok ? {} : { status: res.status }) };
  return {
    ok: false,
    status: res.status,
    error:
      res.status === 404 || res.status >= 500
        ? "Die Anmeldung ist gerade nicht erreichbar. Versuch es später noch einmal."
        : `Unerwartete Antwort vom Server (HTTP ${res.status}).`,
  };
}

/** Anzeige der Status (gleiche Begriffe in Admin, CSV und Abmeldeseite). */
export const STATUS_LABEL: Record<string, string> = {
  registered: "Im Lostopf",
  confirmed: "Dabei",
  waitlist: "Warteliste",
  cancelled: "Abgemeldet",
  excluded: "Ausgeschlossen",
};

export const PHASE_LABEL: Record<string, string> = {
  upcoming: "Anmeldung noch nicht offen",
  registration: "Anmeldung läuft",
  closed: "Anmeldeschluss vorbei",
  drawn: "Gelost, noch nicht veröffentlicht",
  published: "Ergebnis veröffentlicht",
};

export function formatBerlin(value: string | null | undefined): string {
  if (!value) return "–";
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
