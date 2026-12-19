import { useCallback, useRef, useState } from "react";
import type { Route } from "./+types/home";
import { requestAnalysis } from "~/components/marketing/api";
import { useEdition } from "~/lib/edition";
import { MarketingShell, SiteFooter } from "~/components/marketing/Chrome";
import { normalizeDomain } from "~/components/marketing/data";
import { Demo, type DemoRequest } from "~/components/marketing/Demo";
import { HOME_FAQ } from "~/components/marketing/faqContent";
import { Hero } from "~/components/marketing/Hero";
import { prefersReducedMotion } from "~/components/marketing/motion";
import { FaqSection, Facts, Final, Kinds, Pricing, SelfHost, Way } from "~/components/marketing/Sections";

export const meta: Route.MetaFunction = () => [
  { title: "AutoBlog: your site's blog, written from your own pages" },
  {
    name: "description",
    content: "Paste your URL. AutoBlog reads your site, plans the posts your customers search for, writes them and publishes them to your own domain on a schedule.",
  },
  { property: "og:type", content: "website" },
  { property: "og:site_name", content: "AutoBlog" },
  { property: "og:title", content: "AutoBlog: your site's blog, written from your own pages" },
  { property: "og:description", content: "Paste your URL. AutoBlog plans, writes and publishes SEO posts to your own domain on a schedule." },
  { name: "twitter:card", content: "summary" },
];

export default function Home() {
  const edition = useEdition();
  const [request, setRequest] = useState<DemoRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const seq = useRef(0);

  const scrollToDemo = () => {
    document.getElementById("demo")?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  const onAnalyze = useCallback(
    (raw: string): string | null => {
      const domain = normalizeDomain(raw);
      if (!domain) return "Enter a domain like yourshop.com. No path needed.";
      if (edition === "demo") {
        // The public demo never calls the AI: show the example flow for the typed domain instead.
        seq.current++;
        setMessage({ text: "This demo uses example data. Self-host AutoBlog to scan real sites.", error: false });
        setRequest({ id: seq.current, kind: "example", domain });
        scrollToDemo();
        return null;
      }
      if (busy) return null;
      const id = ++seq.current;
      const result = requestAnalysis(domain);
      setBusy(true);
      setMessage({ text: `Scanning ${domain}. This usually takes under a minute.`, error: false });
      setRequest({ id, kind: "real", domain, result });
      result.then(
        () => {
          if (id === seq.current) setMessage(null);
        },
        (e: unknown) => {
          if (id === seq.current) setMessage({ text: e instanceof Error ? e.message : "We could not scan that site. Try again.", error: true });
        },
      ).finally(() => setBusy(false));
      scrollToDemo();
      return null;
    },
    [busy, edition],
  );

  const onExample = useCallback((domain: string) => {
    seq.current++;
    setMessage(null);
    setRequest({ id: seq.current, kind: "example", domain });
    scrollToDemo();
  }, []);

  return (
    <MarketingShell>
      <Hero onAnalyze={onAnalyze} onExample={onExample} busy={busy} message={message} />
      <main>
        <Demo request={request} />
        <Way />
        <Kinds />
        <Facts />
        {edition === "cloud" ? <Pricing /> : <SelfHost />}
        <FaqSection items={HOME_FAQ} />
        <Final />
      </main>
      <SiteFooter />
    </MarketingShell>
  );
}
