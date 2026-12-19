// Owner: billing-domains agent. /dashboard/sites/:siteId/domains
import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Form, Link, data, useNavigation } from "react-router";
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import type { Route } from "./+types/domains";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { orgs, sites } from "../../../server/db/schema";
import { planLimits } from "../../../shared/plans";
import { DomainError, addDomain, listDomains, refreshDomain, removeDomain, type DnsRecord, type DomainView } from "../../../server/domains/cloudflare";
import { proxySnippets, type ProxySnippet } from "../../../server/domains/snippets";
import { PageHeader, Section, StatusText, type StatusTone } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "~/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";

export const meta: Route.MetaFunction = () => [{ title: "Domains · AutoBlog" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const { orgId } = await requireAuth(request, env);
  const db = getDb(env);
  const site = await db.query.sites.findFirst({
    where: and(eq(sites.id, params.siteId), eq(sites.orgId, orgId)),
    columns: { id: true, slug: true, domain: true, blogTitle: true },
  });
  if (!site) throw data("Site not found", { status: 404 });
  const org = await db.query.orgs.findFirst({ where: eq(orgs.id, orgId), columns: { plan: true } });
  const plan = planLimits(org?.plan);
  const list = await listDomains(env, orgId, site.id);
  const apex = site.domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return {
    site: { id: site.id, slug: site.slug, domain: apex, title: site.blogTitle },
    defaultUrl: `https://${site.slug}.${env.BLOG_ROOT_DOMAIN}`,
    cnameTarget: env.CNAME_TARGET,
    plan: { name: plan.name, customDomain: plan.customDomain, pathProxy: plan.pathProxy },
    subdomains: list.filter((d) => d.mode === "subdomain"),
    paths: list.filter((d) => d.mode === "path"),
    snippets: proxySnippets(site.slug, env, apex || "yoursite.com"),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { orgId } = await requireAuth(request, env);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "add") {
      const mode = form.get("mode") === "path" ? "path" : "subdomain";
      const domain = await addDomain(env, orgId, { siteId: params.siteId, hostname: String(form.get("hostname") ?? ""), mode });
      return { ok: true as const, intent, domainId: domain.id };
    }
    const id = String(form.get("id") ?? "");
    if (intent === "refresh") {
      const domain = await refreshDomain(env, orgId, id);
      return { ok: true as const, intent, domainId: domain.id };
    }
    if (intent === "delete") {
      await removeDomain(env, orgId, id);
      return { ok: true as const, intent, domainId: id };
    }
    return data({ ok: false as const, intent, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    if (e instanceof DomainError) return data({ ok: false as const, intent, error: e.message }, { status: e.status });
    console.error("[domains] action failed", e);
    return data({ ok: false as const, intent, error: "Something went wrong. Try again." }, { status: 500 });
  }
}

// ---------------------------------------------------------------- UI

const STATUS: Record<DomainView["status"], { label: string; tone: StatusTone }> = {
  active: { label: "Live", tone: "active" },
  pending: { label: "Waiting for DNS", tone: "attention" },
  failed: { label: "Needs attention", tone: "error" },
};

const ICON = "size-4 text-muted-foreground";

/** Copy to clipboard. Icon-only by default (with a tooltip); pass `label` to show text. */
function CopyButton({ text, label, what = "value" }: { text: string; label?: string; what?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  };
  const icon = copied ? <Check className={ICON} strokeWidth={1.5} /> : <Copy className={ICON} strokeWidth={1.5} />;
  if (label) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={copy} aria-label={`Copy ${what}`}>
        {icon}
        {copied ? "Copied" : label}
      </Button>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" onClick={copy} aria-label={`Copy ${what}: ${text.slice(0, 40)}`}>
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  );
}

/** DNS "name" relative to the customer's zone, e.g. blog.example.com -> blog. */
function relativeName(name: string, hostname: string): string {
  const parts = hostname.split(".");
  const zone = parts.slice(-2).join(".");
  if (name === zone) return "@";
  return name.endsWith(`.${zone}`) ? name.slice(0, -(zone.length + 1)) : name;
}

const PURPOSE: Record<DnsRecord["purpose"], string> = {
  routing: "Points your domain at your blog",
  ownership: "Proves you own the domain",
  certificate: "Issues the HTTPS certificate",
};

function RecordsTable({ domain }: { domain: DomainView }) {
  return (
    <div className="rounded-lg border">
      <Table className="min-w-[560px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3 text-muted-foreground">Type</TableHead>
            <TableHead className="px-3 text-muted-foreground">Name</TableHead>
            <TableHead className="px-3 text-muted-foreground">Value</TableHead>
            <TableHead className="px-3 text-muted-foreground">Why</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {domain.records.map((r) => {
            const name = relativeName(r.name, domain.hostname);
            return (
              <TableRow key={`${r.type}-${r.name}-${r.value}`} className="hover:bg-transparent">
                <TableCell className="px-3 align-top font-medium">
                  <span className="inline-flex h-7 items-center">{r.type}</span>
                </TableCell>
                <TableCell className="px-3 align-top whitespace-normal">
                  <div className="flex items-start gap-1">
                    <span className="min-h-7 py-1 break-all">{name}</span>
                    <CopyButton text={name} what="name" />
                  </div>
                </TableCell>
                <TableCell className="px-3 align-top whitespace-normal">
                  <div className="flex items-start gap-1">
                    <span className="min-h-7 py-1 break-all">{r.value}</span>
                    <CopyButton text={r.value} what="value" />
                  </div>
                </TableCell>
                <TableCell className="px-3 align-top whitespace-normal text-muted-foreground">
                  <span className="inline-flex min-h-7 items-center">{PURPOSE[r.purpose]}</span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function RemoveDomain({ domain, busy }: { domain: DomainView; busy: string | null }) {
  const [open, setOpen] = useState(false);
  const removing = busy === `delete:${domain.id}`;
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={removing}>
          {removing ? "Removing…" : "Remove"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect {domain.hostname}?</AlertDialogTitle>
          <AlertDialogDescription>
            Your blog stops loading at this address. It stays live at its default address, and you can connect the domain again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Form method="post" onSubmit={() => setOpen(false)}>
            <input type="hidden" name="intent" value="delete" />
            <input type="hidden" name="id" value={domain.id} />
            <Button type="submit" variant="destructive" className="w-full sm:w-auto">
              Disconnect
            </Button>
          </Form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DomainCard({ domain, busy }: { domain: DomainView; busy: string | null }) {
  const status = STATUS[domain.status];
  const checking = busy === `refresh:${domain.id}`;
  const showRecords = domain.status !== "active" && domain.records.length > 0;
  const showErrors = domain.errors.length > 0 && domain.status !== "active";
  const href = `https://${domain.hostname}${domain.mode === "path" ? "/blog" : ""}`;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="min-w-0 truncate">
          <a href={href} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
            {domain.hostname}
            {domain.mode === "path" ? "/blog" : ""}
          </a>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusText tone={status.tone}>{status.label}</StatusText>
          {domain.dev ? <StatusText>Test mode</StatusText> : null}
        </CardDescription>
        <CardAction className="flex flex-wrap items-center gap-2">
          {(domain.mode === "subdomain" || domain.status !== "active") && (
            <Form method="post">
              <input type="hidden" name="intent" value="refresh" />
              <input type="hidden" name="id" value={domain.id} />
              <Button type="submit" variant="outline" disabled={checking}>
                {checking ? "Checking…" : "Check now"}
              </Button>
            </Form>
          )}
          <RemoveDomain domain={domain} busy={busy} />
        </CardAction>
      </CardHeader>
      {showRecords || showErrors ? (
        <CardContent className="grid gap-4">
          {showRecords ? (
            <>
              <p className="text-sm text-muted-foreground">
                {domain.mode === "path" ? "Prove you own this domain by adding this TXT record, then click Check now. " : ""}
                Add these records where you manage DNS for your domain. Changes usually show up within minutes, sometimes up to a day.
              </p>
              <RecordsTable domain={domain} />
            </>
          ) : null}
          {showErrors ? (
            <ul className="grid gap-1 text-sm text-destructive">
              {domain.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}

function SnippetTabs({ snippets }: { snippets: ProxySnippet[] }) {
  const first = snippets[0];
  if (!first) return null;
  return (
    <Tabs defaultValue={first.id} className="gap-3">
      <TabsList aria-label="Where your site is hosted" className="max-w-full justify-start overflow-x-auto">
        {snippets.map((s) => (
          <TabsTrigger key={s.id} value={s.id} className="flex-none px-2.5">
            {s.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {snippets.map((s) => (
        <TabsContent key={s.id} value={s.id} className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{s.filename}</span>
            <CopyButton text={s.code} label="Copy snippet" what={`${s.label} snippet`} />
          </div>
          <pre className="overflow-x-auto whitespace-pre rounded-lg bg-muted p-4 font-sans text-sm leading-relaxed">{s.code}</pre>
        </TabsContent>
      ))}
    </Tabs>
  );
}

function UpgradePrompt({ title, text }: { title: string; text: string }) {
  return (
    <Alert>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{text}</AlertDescription>
      <AlertAction>
        <Button asChild size="sm">
          <Link to="/dashboard/billing">See plans</Link>
        </Button>
      </AlertAction>
    </Alert>
  );
}

function AddDomainForm({
  mode,
  inputId,
  label,
  description,
  placeholder,
  defaultValue,
  submitLabel,
  busyLabel,
  busy,
}: {
  mode: "subdomain" | "path";
  inputId: string;
  label: string;
  description: ReactNode;
  placeholder?: string;
  defaultValue?: string;
  submitLabel: string;
  busyLabel: string;
  busy: string | null;
}) {
  const submitting = busy === `add:${mode}`;
  return (
    <Card>
      <CardContent>
        <Form method="post">
          <input type="hidden" name="intent" value="add" />
          <input type="hidden" name="mode" value={mode} />
          <Field>
            <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id={inputId}
                name="hostname"
                required
                placeholder={placeholder}
                defaultValue={defaultValue}
                autoComplete="off"
                spellCheck={false}
                className="sm:max-w-sm"
              />
              <Button type="submit" disabled={submitting}>
                {submitting ? busyLabel : submitLabel}
              </Button>
            </div>
            <FieldDescription>{description}</FieldDescription>
          </Field>
        </Form>
      </CardContent>
    </Card>
  );
}

export default function Domains({ loaderData, actionData }: Route.ComponentProps) {
  const { site, defaultUrl, cnameTarget, plan, subdomains, paths, snippets } = loaderData;
  const [tab, setTab] = useState<"subdomain" | "path">(paths.length && !subdomains.length ? "path" : "subdomain");
  const nav = useNavigation();
  const fd = nav.state !== "idle" ? nav.formData : undefined;
  const busy = fd ? `${fd.get("intent")}:${fd.get("id") ?? fd.get("mode") ?? ""}` : null;
  const error = actionData && !actionData.ok ? actionData.error : null;
  const sample = site.domain ? `blog.${site.domain.replace(/^www\./, "")}` : "blog.yoursite.com";

  return (
    <TooltipProvider>
      <PageHeader
        title="Domain"
        description={
          <>
            Where readers find{" "}
            <Link to={`/dashboard/sites/${site.id}`} className="text-foreground underline-offset-4 hover:underline">
              {site.title}
            </Link>
            .
          </>
        }
      />

      <div className="grid gap-8">
        <Card>
          <CardHeader>
            <CardDescription>Your blog is live at</CardDescription>
            <CardTitle className="min-w-0 break-all">
              <a href={defaultUrl} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                {defaultUrl.replace(/^https:\/\//, "")}
              </a>
            </CardTitle>
            <CardAction>
              <CopyButton text={defaultUrl} label="Copy" what="blog address" />
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">Put it on your own domain for better search ranking and trust.</p>
          </CardContent>
        </Card>

        <Tabs value={tab} onValueChange={(v) => setTab(v === "path" ? "path" : "subdomain")} className="gap-4">
          <TabsList aria-label="Domain setup">
            <TabsTrigger value="subdomain" className="px-3">
              blog.yoursite.com
            </TabsTrigger>
            <TabsTrigger value="path" className="px-3">
              yoursite.com/blog
            </TabsTrigger>
          </TabsList>

          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <TabsContent value="subdomain" className="grid gap-4">
            {!plan.customDomain ? (
              <UpgradePrompt title="Upgrade to use your own domain" text={`Custom domains aren't part of the ${plan.name} plan.`} />
            ) : (
              <>
                {subdomains.length === 0 && (
                  <AddDomainForm
                    mode="subdomain"
                    inputId="hostname"
                    label="Subdomain you own"
                    placeholder={sample}
                    submitLabel="Connect"
                    busyLabel="Connecting…"
                    busy={busy}
                    description={
                      <>
                        Next you'll add a CNAME record for <span className="font-medium text-foreground">blog</span> pointing to{" "}
                        <span className="font-medium text-foreground">{cnameTarget}</span>.
                      </>
                    }
                  />
                )}
                {subdomains.map((d) => (
                  <DomainCard key={d.id} domain={d} busy={busy} />
                ))}
              </>
            )}
          </TabsContent>

          <TabsContent value="path" className="grid gap-8">
            {!plan.pathProxy ? (
              <UpgradePrompt title="Upgrade to serve your blog at /blog" text="Serving your blog at yoursite.com/blog is part of the Growth and Agency plans." />
            ) : (
              <>
                <Section title="Forward /blog to your blog" description="Pick where your site is hosted and add the snippet.">
                  <SnippetTabs snippets={snippets} />
                </Section>
                {paths.length === 0 ? (
                  <AddDomainForm
                    mode="path"
                    inputId="path-host"
                    label="Your site's domain"
                    defaultValue={site.domain}
                    submitLabel="I've added the snippet"
                    busyLabel="Saving…"
                    busy={busy}
                    description="We use it for links and search engines, so posts count toward your main site."
                  />
                ) : (
                  <Section title="Your domain">
                    {paths.map((d) => (
                      <DomainCard key={d.id} domain={d} busy={busy} />
                    ))}
                  </Section>
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </TooltipProvider>
  );
}
