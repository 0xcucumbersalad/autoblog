/** Same-origin path for post-login redirects; anything else falls back. */
export function safeNext(next: string | null | undefined, fallback: string): string {
  // Browsers drop tab/CR/LF and treat "\" as "/" when parsing URLs, so "/\t/evil.com" or "/x\\..\\" tricks become
  // protocol-relative. Reject control chars and backslashes anywhere.
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  return next;
}
