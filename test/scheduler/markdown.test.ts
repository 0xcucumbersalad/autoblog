import { describe, expect, it } from "vitest";
import { isSafeHref, renderMarkdown } from "../../server/markdown";

describe("renderMarkdown", () => {
  it("renders allowed markdown", () => {
    const html = renderMarkdown("## Title\n\nSome **bold** and *em* with [a link](https://example.com \"T\").\n\n- one\n- two\n\n> quote\n\n```js\nconst x = 1;\n```\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\n---\n\n![alt](https://img.example.com/x.png)");
    expect(html).toContain("<h2>Title</h2>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('<a rel="noopener" href="https://example.com" title="T">a link</a>');
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain('<code class="language-js">');
    expect(html).toContain("<table>");
    expect(html).toContain('<th align="center">b</th>');
    expect(html).toContain("<hr");
    expect(html).toContain('<img src="https://img.example.com/x.png" alt="alt"');
  });

  it("strips script tags and their content", () => {
    const html = renderMarkdown("hello <script>alert(1)</script> world\n\n<script src=x></script>");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain("alert(1)");
  });

  it("strips event handlers", () => {
    const html = renderMarkdown('<img src="https://x.com/a.png" onerror="alert(1)">\n\n<p onclick="alert(2)">hi</p>');
    expect(html).not.toMatch(/onerror|onclick/i);
    expect(html).not.toContain("alert(");
  });

  it("drops javascript:, data: and obfuscated hrefs", () => {
    for (const md of [
      "[x](javascript:alert(1))",
      '<a href="javascript:alert(1)">x</a>',
      '<a href="JaVaScRiPt:alert(1)">x</a>',
      '<a href="jav&#x61;script:alert(1)">x</a>',
      '<a href="jav&#97;script&colon;alert(1)">x</a>',
      '<a href=" java\tscript:alert(1)">x</a>',
      '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>',
      '<a href="vbscript:msgbox(1)">x</a>',
    ]) {
      const html = renderMarkdown(md);
      expect(html, md).not.toMatch(/href=/i);
      expect(html.toLowerCase(), md).not.toContain("javascript:");
    }
  });

  it("keeps relative and http links, adds noopener", () => {
    expect(renderMarkdown("[a](/pricing)")).toContain('<a rel="noopener" href="/pricing">a</a>');
    expect(renderMarkdown("[a](http://example.com/x?y=1)")).toContain('href="http://example.com/x?y=1"');
  });

  it("only allows https images", () => {
    expect(renderMarkdown("![a](http://x.com/a.png)")).not.toContain("src=");
    expect(renderMarkdown('<img src="javascript:alert(1)">')).not.toContain("src=");
    expect(renderMarkdown('<img src="data:image/svg+xml,<svg onload=alert(1)>">')).not.toContain("src=");
  });

  it("removes non-allowlisted tags and attributes", () => {
    const html = renderMarkdown('<iframe src="https://evil"></iframe><style>body{}</style><div style="color:red" class="x">t</div><h1>Big</h1><h6>Small</h6><svg><script>1</script></svg><form><input></form>');
    expect(html).not.toMatch(/<iframe|<style|<div|style=|<svg|<form|<input|<h1|<h6/i);
    expect(html).toContain("<h2>Big</h2>");
    expect(html).toContain("<h4>Small</h4>");
  });

  it("does not let attribute values break out", () => {
    const html = renderMarkdown('<a href="https://x.com/&quot;onmouseover=alert(1)" title="a&quot; onmouseover=&quot;alert(1)">x</a>');
    // Quotes stay entity-encoded inside the value; no new attribute is created.
    expect(html).not.toMatch(/\sonmouseover=["']?alert/i);
    expect(html).toContain("&quot;");
  });

  it("drops comments", () => {
    expect(renderMarkdown("a <!-- <script>x</script> --> b")).not.toContain("<!--");
  });

  it("isSafeHref", () => {
    expect(isSafeHref("https://a.com")).toBe(true);
    expect(isSafeHref("#top")).toBe(true);
    expect(isSafeHref("javascript:void(0)")).toBe(false);
    expect(isSafeHref("mailto:a@b.c")).toBe(false);
  });
});
