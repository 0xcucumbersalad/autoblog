// Deterministic clean-up of model output (pure functions, unit-tested).

/** Lowercase ASCII kebab-case, max `max` chars, cut on a word boundary. */
export function slugify(input: string, max = 60): string {
  const base = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base.length <= max) return base || "post";
  const cut = base.slice(0, max + 1);
  const i = cut.lastIndexOf("-");
  return (i > 20 ? cut.slice(0, i) : base.slice(0, max)).replace(/-+$/g, "") || "post";
}

/** Trims to `max` chars on a word boundary, adding "…" only when it had to cut. */
export function clampText(input: string, max: number): string {
  const s = input.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const i = cut.lastIndexOf(" ");
  return `${(i > max * 0.6 ? cut.slice(0, i) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** Accepts "/pricing", "pricing", "https://site.com/pricing" and returns "/pricing" (no trailing slash, no query). */
export function toPath(entry: string): string | null {
  const s = entry.trim();
  if (!s) return null;
  try {
    const u = new URL(s, "https://placeholder.invalid");
    let p = u.pathname.replace(/\/{2,}/g, "/");
    if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
    return p || "/";
  } catch {
    return null;
  }
}

export function normalizePaths(entries: string[]): string[] {
  return [...new Set(entries.map(toPath).filter((p): p is string => !!p))];
}

/** Removes a wrapping ``` fence, drops a leading H1 and demotes any other H1 to H2. */
export function cleanMarkdown(md: string): string {
  let s = md.replace(/\r\n/g, "\n").trim();
  const fence = s.match(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/i);
  if (fence) s = fence[1].trim();
  const lines = s.split("\n");
  const firstIdx = lines.findIndex((l) => l.trim() !== "");
  if (firstIdx !== -1 && /^#\s/.test(lines[firstIdx])) lines.splice(firstIdx, 1);
  let inCode = false;
  const out = lines.map((l) => {
    if (/^```/.test(l)) inCode = !inCode;
    if (!inCode && /^#\s/.test(l)) return `#${l}`;
    return l;
  });
  return out.join("\n").trim();
}

/**
 * Keeps only links to allowed customer paths (rewritten to absolute https://domain/path, max `maxLinks`),
 * turns every other link into plain text and removes images.
 */
export function rewriteLinks(md: string, domain: string, allowedPaths: string[], maxLinks = 4): string {
  const allowed = new Set(normalizePaths(allowedPaths));
  const host = domain.toLowerCase().replace(/^www\./, "");
  let used = 0;
  const resolve = (target: string): string | null => {
    let path: string | null = null;
    if (target.startsWith("/") && !target.startsWith("//")) path = toPath(target);
    else {
      try {
        const u = new URL(target);
        if ((u.protocol === "https:" || u.protocol === "http:") && u.hostname.toLowerCase().replace(/^www\./, "") === host) path = toPath(u.pathname);
      } catch {
        return null;
      }
    }
    return path && allowed.has(path) ? `https://${host}${path === "/" ? "/" : path}` : null;
  };

  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_all, text: string, target: string) => {
      const abs = resolve(target);
      if (abs && used < maxLinks) {
        used++;
        return `[${text}](${abs})`;
      }
      return text;
    })
    .replace(/<(https?:\/\/[^>\s]+)>/g, (_all, u: string) => (resolve(u) ? `<${resolve(u)}>` : ""));
}
