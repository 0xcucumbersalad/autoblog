import { Link } from "react-router";
import type { Route } from "./+types/faq";
import { MarketingShell, SiteFooter, btnPrimary } from "~/components/marketing/Chrome";
import { FAQ_GROUPS } from "~/components/marketing/faqContent";
import { Band, calloutClass } from "~/components/marketing/LongForm";
import { FaqList } from "~/components/marketing/Sections";

export const meta: Route.MetaFunction = () => [
  { title: "FAQ · AutoBlog" },
  {
    name: "description",
    content: "Answers about AutoBlog: how the scan works, bringing your own AI key, scheduling and approval, custom domains, SEO, cancelling and exporting your posts.",
  },
];

export default function Faq() {
  return (
    <MarketingShell>
      <Band eyebrow="Help" title="Questions and answers" lead="Everything people ask before they paste their URL, and a few things they ask after." />
      <main className="mx-auto max-w-[800px] px-[clamp(16px,4vw,32px)] py-[clamp(48px,6vw,96px)]">
        {FAQ_GROUPS.map((g) => (
          <section className="mb-14" key={g.title}>
            <h2 className="mb-4 font-serif text-[clamp(26px,3vw,32px)] leading-[1.15] font-medium tracking-[-0.01em]">{g.title}</h2>
            <FaqList items={g.items} />
          </section>
        ))}
        <div className={calloutClass + " [&_a]:text-ink"}>
          Still stuck? Email <a href="mailto:hello@autoblog.app">hello@autoblog.app</a> and a person will answer.
        </div>
        <Link className={btnPrimary} to="/">
          Scan my site for free
        </Link>
      </main>
      <SiteFooter />
    </MarketingShell>
  );
}
