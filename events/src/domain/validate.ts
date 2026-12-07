import { AppError } from "../lib/errors";

/** Felder der Anmeldung, wie sie die Website schickt (JSON). */
export interface RegistrationInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  gender: string;
  level: number;
  note: string;
  photoConsent: boolean;
}

export const GENDERS = ["Weiblich", "Männlich", "Divers"] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LEVEL_RE = /^\d(\.\d{1,2})?$/;

function clean(value: unknown, max: number): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
}

/** Honeypot: Das versteckte Feld „website“ füllen nur Bots aus. */
export function isBot(body: Record<string, unknown>): boolean {
  return typeof body.website === "string" && body.website.trim() !== "";
}

/**
 * Prüft die Anmeldung. Die Meldungen entsprechen denen der Seite (Du-Form, sagt, was zu tun ist).
 * Wirft AppError(400) mit allen Feldfehlern.
 */
export function validateRegistration(body: Record<string, unknown>): RegistrationInput {
  const fields: Record<string, string> = {};
  const firstName = clean(body.firstName, 60);
  const lastName = clean(body.lastName, 60);
  const email = clean(body.email, 120).toLowerCase();
  const phone = clean(body.phone, 40);
  const gender = clean(body.gender, 20);
  const levelRaw = clean(body.level, 10).replace(",", ".");
  const note = clean(body.note, 500);

  if (!firstName) fields.firstName = "Gib deinen Vornamen ein.";
  if (!lastName) fields.lastName = "Gib deinen Nachnamen ein.";
  if (!EMAIL_RE.test(email)) fields.email = "Gib eine E-Mail-Adresse mit @ ein, z. B. name@beispiel.de.";
  if (phone.replace(/\D/g, "").length < 6) fields.phone = "Gib deine Mobilnummer ein, z. B. +49 171 1234567.";
  if (!(GENDERS as readonly string[]).includes(gender)) fields.gender = "Wähl ein Geschlecht aus.";
  const level = Number(levelRaw);
  if (!LEVEL_RE.test(levelRaw) || level > 7) {
    fields.level = "Gib dein Playtomic-Level als Zahl zwischen 0 und 7 ein, z. B. 2,5.";
  }
  if (body.cancellationPromise !== true) {
    fields.cancellationPromise = "Bestätige, dass du dich abmeldest, falls du nicht kommen kannst.";
  }
  if (body.privacy !== true) fields.privacy = "Stimm der Datenschutzerklärung zu.";

  if (Object.keys(fields).length > 0) {
    throw new AppError(400, "Bitte prüf deine Angaben.", fields);
  }
  return { firstName, lastName, email, phone, gender, level, note, photoConsent: body.photoConsent === true };
}
