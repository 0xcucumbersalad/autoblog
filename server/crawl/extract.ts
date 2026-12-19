// HTML -> text extraction with Cloudflare HTMLRewriter (streaming, no DOM).
import { collapseWs, decodeEntities } from "./urls";

export interface ExtractedPage {
  title: string;
  description: string;
  headings: string[];
  blocks: string[];
  links: string[];
}

type SegKind = "title" | "heading" | "block";

const BLOCK_SELECTOR = "p, li, div, section, article, main, aside, header, td, th, dd, dt, blockquote, figcaption, pre, tr, ul, ol";
const SKIP_SELECTOR = "script, style, noscript, template, svg, nav, footer, iframe, select, option";

/** Streams `res` through HTMLRewriter and returns title, meta description, h1–h3 headings, text blocks and hrefs. */
export async function extractFromHtml(res: Response): Promise<ExtractedPage> {
  const out: ExtractedPage = { title: "", description: "", headings: [], blocks: [], links: [] };
  let ogDescription = "";
  let skipDepth = 0;
  let kind: SegKind = "block";
  let buf = "";

  const flush = () => {
    const t = collapseWs(decodeEntities(buf));
    buf = "";
    if (!t) return;
    if (kind === "title") out.title ||= t;
    else if (kind === "heading") out.headings.push(t);
    else out.blocks.push(t);
  };
  const start = (k: SegKind) => {
    flush();
    kind = k;
  };

  const rewriter = new HTMLRewriter()
    .on("title", {
      element(el) {
        start("title");
        el.onEndTag(() => start("block"));
      },
    })
    .on("h1, h2, h3", {
      element(el) {
        start("heading");
        el.onEndTag(() => start("block"));
      },
    })
    .on("h4, h5, h6", {
      element(el) {
        start("block");
        el.onEndTag(() => start("block"));
      },
    })
    .on(BLOCK_SELECTOR, {
      element() {
        // Block boundaries split segments, except inside a heading/title (e.g. <h1><div>..</div></h1>).
        if (kind === "block") start("block");
      },
    })
    .on(SKIP_SELECTOR, {
      element(el) {
        skipDepth++;
        el.onEndTag(() => {
          skipDepth = Math.max(0, skipDepth - 1);
        });
      },
    })
    .on("meta", {
      element(el) {
        const name = (el.getAttribute("name") ?? el.getAttribute("property") ?? "").toLowerCase();
        const content = el.getAttribute("content") ?? "";
        if (name === "description") out.description ||= collapseWs(decodeEntities(content));
        else if (name === "og:description") ogDescription ||= collapseWs(decodeEntities(content));
      },
    })
    .on("a[href]", {
      element(el) {
        if (out.links.length < 500) out.links.push(el.getAttribute("href") ?? "");
      },
    })
    .onDocument({
      text(t) {
        if (skipDepth > 0 && kind !== "title") return;
        if (buf.length < 20_000) buf += t.text;
      },
      end() {
        flush();
      },
    });

  await rewriter.transform(res).arrayBuffer();
  flush();
  out.description ||= ogDescription;
  out.headings = dedupe(out.headings).slice(0, 40);
  out.blocks = dedupe(out.blocks.filter((b) => b.length >= 25 || /[.!?]$/.test(b)));
  return out;
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = i.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Builds the model-facing page text: description, headings, then blocks, capped at maxChars. */
export function composePageText(p: Pick<ExtractedPage, "description" | "headings" | "blocks">, maxChars = 4000): string {
  const parts: string[] = [];
  if (p.description) parts.push(p.description);
  if (p.headings.length) parts.push(p.headings.map((h) => `# ${h}`).join("\n"));
  parts.push(...p.blocks);
  let text = "";
  for (const part of parts) {
    if (text.length + part.length + 1 > maxChars) {
      const room = maxChars - text.length - 1;
      if (room > 80) text += (text ? "\n" : "") + part.slice(0, room);
      break;
    }
    text += (text ? "\n" : "") + part;
  }
  return text;
}

/** Plain text length used to decide whether a page is a client-rendered SPA shell. */
export function contentLength(p: Pick<ExtractedPage, "headings" | "blocks">): number {
  return p.headings.join(" ").length + p.blocks.join(" ").length;
}
