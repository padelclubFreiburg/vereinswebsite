import type { Env } from "../env";
import { AppError } from "./errors";

const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export function text(body: string, contentType: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status: 200, headers: { ...BASE_HEADERS, "Content-Type": contentType, ...headers } });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return json({ ok: false, error: err.message, ...(err.fields ? { fields: err.fields } : {}) }, err.status);
  }
  console.error("Unerwarteter Fehler", err instanceof Error ? err.stack ?? err.message : String(err));
  return json({ ok: false, error: "Da ist etwas schiefgelaufen. Versuch es bitte gleich noch einmal." }, 500);
}

/** Liest einen JSON-Body (höchstens maxBytes) als Objekt. */
export async function readJson(request: Request, maxBytes = 10_000): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new AppError(413, "Die Anfrage ist zu groß.");
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new AppError(400, "Die Anfrage ist ungültig.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new AppError(400, "Die Anfrage ist ungültig.");
  return data as Record<string, unknown>;
}

/** Erlaubte Herkünfte für schreibende Anfragen: die Website (mit und ohne www), lokal localhost. */
export function allowedOrigins(env: Env): Set<string> {
  const origins = new Set<string>();
  try {
    const url = new URL(env.PUBLIC_URL);
    origins.add(url.origin);
    const host = url.hostname.startsWith("www.") ? url.hostname.slice(4) : `www.${url.hostname}`;
    if (!url.hostname.startsWith("localhost")) origins.add(`${url.protocol}//${host}`);
  } catch {
    /* PUBLIC_URL fehlt: nur die Ausnahmen für die Entwicklung */
  }
  if (env.ENVIRONMENT !== "production") {
    for (const port of ["4321", "8787"]) {
      origins.add(`http://localhost:${port}`);
      origins.add(`http://127.0.0.1:${port}`);
    }
  }
  return origins;
}

/**
 * Schreibende Anfragen nur von der eigenen Website (Schutz gegen fremde Seiten, die im Namen
 * eingeloggter Admins Formulare abschicken). Browser senden bei POST immer einen Origin.
 */
export function assertSameOrigin(request: Request, env: Env): void {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins(env).has(origin)) {
    throw new AppError(403, "Diese Anfrage ist von hier aus nicht erlaubt.");
  }
}

export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unbekannt";
}
