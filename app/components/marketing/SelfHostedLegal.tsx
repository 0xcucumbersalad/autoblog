// Self-hosted edition only. Terms and privacy for an AutoBlog server are set by whoever runs it.
import type { ReactNode } from "react";
import { MarketingShell, SiteFooter } from "./Chrome";
import { Band, calloutClass, proseClass } from "./LongForm";
import { pageX } from "./Sections";

export function SelfHostedLegal({ title, highlight, lead, children }: { title: string; highlight: string; lead: string; children: ReactNode }) {
  return (
    <MarketingShell>
      <Band eyebrow="Legal" title={title} highlight={highlight} lead={lead} />
      <main className={pageX + " py-[clamp(48px,6vw,96px)]"}>
        <article className={proseClass}>
          <p className={calloutClass}>
            This AutoBlog server is self-hosted. Its operator, not the AutoBlog project, provides the service and is responsible for these terms and for any personal data it processes.
          </p>
          {children}
        </article>
      </main>
      <SiteFooter />
    </MarketingShell>
  );
}
