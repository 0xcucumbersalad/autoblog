// Owner: integrations-ui agent. Pure helpers for API keys + webhooks (no DB, no bindings): unit-tested in test/integrations.
import type { WebhookEvent } from "../db/schema";
import { assertPublicHttpUrl, isSsrfError } from "../security/ssrf";

/** Validation / limit failure. Callers map it to an action error (message is user-facing). */
export class IntegrationError extends Error {
  constructor(
    message: string,
    public status: 400 | 402 | 404 | 409 | 422 = 400,
  ) {
    super(message);
  }
}

export const KEY_PREFIX = "ab_pk_";
export const SECRET_PREFIX = "whsec_";
export const RANDOM_LENGTH = 32;
/** Stored + displayed prefix length ("ab_pk_" + 6 random chars). */
export const DISPLAY_PREFIX_LENGTH = 12;
export const MAX_ACTIVE_KEYS = 10;
export const MAX_WEBHOOKS = 5;
export const MAX_ORIGINS = 10;
export const MAX_KEY_NAME = 60;
export const MAX_URL_LENGTH = 2048;
export const WEBHOOK_EVENTS: readonly WebhookEvent[] = ["post.published", "post.updated", "post.unpublished"];

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
// Largest multiple of 62 that fits in a byte (62 * 4 = 248): bytes >= 248 are rejected so every char is equally likely.
const REJECT_AT = 248;

/** `length` uniformly random base62 chars from crypto.getRandomValues (rejection sampling, no modulo bias). */
export function randomBase62(length: number, getRandom: (buf: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  let out = "";
  while (out.length < length) {
    const buf = getRandom(new Uint8Array(Math.max(16, (length - out.length) * 2)));
    for (const byte of buf) {
      if (byte >= REJECT_AT) continue;
      out += BASE62[byte % 62];
      if (out.length === length) break;
    }
  }
  return out;
}

export function generateApiKey(): string {
  return KEY_PREFIX + randomBase62(RANDOM_LENGTH);
}

export function generateWebhookSecret(): string {
  return SECRET_PREFIX + randomBase62(RANDOM_LENGTH);
}

export const API_KEY_RE = /^ab_pk_[0-9A-Za-z]{32}$/;

export function keyPrefix(key: string): string {
  return key.slice(0, DISPLAY_PREFIX_LENGTH);
}

/** SHA-256 hex of the full key. Only this (and the prefix) is stored. */
export async function hashApiKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function validateKeyName(input: unknown): string {
  const name = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new IntegrationError("Give the key a name.");
  if (name.length > MAX_KEY_NAME) throw new IntegrationError(`Keep the name under ${MAX_KEY_NAME + 1} characters.`);
  return name;
}

/**
 * One allowed origin: `https://host[:port]` or `http://localhost:port`. No path, query, hash or credentials.
 * Returns the normalized origin (lowercase host, default port dropped).
 */
export function normalizeOrigin(input: string): string {
  const raw = input.trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new IntegrationError(`"${input.trim()}" isn't a valid origin. Use https://yoursite.com.`);
  }
  const bad = () => new IntegrationError(`"${input.trim()}" isn't a valid origin. Use https://yoursite.com, without a path.`);
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) throw bad();
  if (url.protocol === "https:") {
    if (!url.hostname || !url.hostname.includes(".")) throw bad();
    return url.origin;
  }
  if (url.protocol === "http:" && url.hostname === "localhost" && url.port !== "") return url.origin;
  throw new IntegrationError(`"${input.trim()}" must use https. Only http://localhost:port is allowed without https.`);
}

/** Textarea / list input -> normalized, de-duplicated origins (max 10). Empty means any site. */
export function parseAllowedOrigins(input: unknown): string[] {
  const parts = Array.isArray(input) ? input.map(String) : typeof input === "string" ? input.split(/[\s,]+/) : [];
  const out: string[] = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    const o = normalizeOrigin(p);
    if (!out.includes(o)) out.push(o);
  }
  if (out.length > MAX_ORIGINS) throw new IntegrationError(`Add at most ${MAX_ORIGINS} origins per key.`);
  return out;
}

export function serializeOrigins(origins: string[]): string | null {
  return origins.length ? origins.join(",") : null;
}

export function deserializeOrigins(stored: string | null | undefined): string[] {
  return stored ? stored.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

/** Webhook target: valid public https URL (SSRF guard), no credentials, sane length. */
export function validateWebhookUrl(input: unknown): string {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) throw new IntegrationError("Enter the URL that should receive events.");
  if (raw.length > MAX_URL_LENGTH) throw new IntegrationError("That URL is too long.");
  let url: URL;
  try {
    url = assertPublicHttpUrl(raw);
  } catch (e) {
    if (isSsrfError(e)) throw new IntegrationError("Use a public https URL. Private, local and internal addresses can't receive webhooks.");
    throw e;
  }
  if (url.protocol !== "https:") throw new IntegrationError("Webhook URLs must use https.");
  url.hash = "";
  return url.toString();
}

/** Non-empty subset of the supported events, in canonical order. */
export function validateEvents(input: unknown): WebhookEvent[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? [input] : [];
  for (const e of list) {
    if (typeof e !== "string" || !(WEBHOOK_EVENTS as readonly string[]).includes(e)) throw new IntegrationError("Pick events from the list.");
  }
  const picked = WEBHOOK_EVENTS.filter((e) => list.includes(e));
  if (!picked.length) throw new IntegrationError("Pick at least one event.");
  return picked;
}

export function assertKeyLimit(activeCount: number): void {
  if (activeCount >= MAX_ACTIVE_KEYS) throw new IntegrationError(`A site can have ${MAX_ACTIVE_KEYS} active keys. Revoke one to create another.`, 409);
}

export function assertWebhookLimit(count: number): void {
  if (count >= MAX_WEBHOOKS) throw new IntegrationError(`A site can have ${MAX_WEBHOOKS} webhooks. Delete one to add another.`, 409);
}
