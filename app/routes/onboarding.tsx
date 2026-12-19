import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, redirect, useFetcher, useNavigate } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/onboarding";
import { getAuth } from "../../server/auth";
import { getDb } from "../../server/db";
import { editionOf } from "../../shared/edition";
import { actionFailure, claimSite, getLlmSummary, getOrg, handleLlmIntent, planFor, updateSite } from "../../server/sites";
import { LlmForm } from "../components/dashboard/LlmForm";
import { ScheduleFields, readScheduleForm } from "../components/dashboard/ScheduleFields";
import { FormNote, Spinner, Wordmark } from "../components/dashboard/AuthForm";
import { getTurnstileToken } from "../lib/turnstile";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";

export const meta: Route.MetaFunction = () => [{ title: "Set up your blog · AutoBlog" }, { name: "robots", content: "noindex" }];

const CLAIM_RE = /^[A-Za-z0-9_-]{1,200}$/;

export async function loader({ request, url }: Route.LoaderArgs) {
  const raw = url.searchParams.get("claim");
  const claim = raw && CLAIM_RE.test(raw) ? raw : null;
  const auth = await getAuth(request, env);
  if (!auth) throw redirect(claim ? `/signup?claim=${encodeURIComponent(claim)}` : "/signup");
  const db = getDb(env);
  const org = await getOrg(db, auth.orgId);
  const plan = planFor(org);
  const llm = await getLlmSummary(env, db, auth.orgId);
  const up = url.searchParams.get("plan");
  // Pricing-page sign-ups continue to checkout; only the hosted edition has billing.
  const upgradePlan = editionOf(env.EDITION) === "cloud" && (up === "starter" || up === "growth" || up === "agency") ? up : null;
  return {
    claim,
    upgradePlan,
    plan: { name: plan.name, requiresOwnModel: plan.requiresOwnModel, autopilot: plan.autopilot, postsPerMonth: plan.postsPerMonth },
    llm: llm ? { baseUrl: llm.baseUrl, model: llm.model, keyHint: llm.keyHint } : null,
  };
}

interface ClaimedSite {
  id: string;
  domain: string;
  slug: string;
  blogTitle: string;
  mode: "approval" | "autopilot";
  schedule: { days: number[]; time: string; timezone: string };
}

type OnboardingAction =
  | { ok: true; intent: "claim"; site: ClaimedSite }
  | { ok: true; intent: "schedule" }
  | { ok: false; intent: string; error: string };

export async function action({ request }: Route.ActionArgs) {
  const auth = await getAuth(request, env);
  if (!auth) throw redirect("/login");
  const db = getDb(env);
  const form = await request.formData();
  const llm = await handleLlmIntent(env, db, auth.orgId, form);
  if (llm) return llm;
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "claim") {
      const site = await claimSite(env, db, auth.orgId, { claimToken: form.get("claimToken"), timezone: form.get("timezone") });
      return {
        ok: true,
        intent: "claim",
        site: {
          id: site.id,
          domain: site.domain,
          slug: site.slug,
          blogTitle: site.blogTitle,
          mode: site.mode,
          schedule: site.scheduleJson ?? { days: [2, 4], time: "09:00", timezone: "UTC" },
        },
      } satisfies OnboardingAction;
    }
    if (intent === "schedule") {
      const { schedule, mode } = readScheduleForm(form);
      await updateSite(env, db, auth.orgId, String(form.get("siteId") ?? ""), { schedule, mode });
      return { ok: true, intent: "schedule" } satisfies OnboardingAction;
    }
    return { ok: false, intent, error: "Unknown action" } satisfies OnboardingAction;
  } catch (e) {
    return { ok: false, intent, error: actionFailure(e).error } satisfies OnboardingAction;
  }
}

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Accepts a plain JSON body or a stream of JSON lines; returns the first object carrying a claimToken. */
async function readClaimToken(res: Response): Promise<{ claimToken: string | null; error: string | null }> {
  const text = await res.text();
  const candidates = [text, ...text.split(/\r?\n/).map((l) => l.replace(/^data:\s*/, ""))];
  let error: string | null = null;
  for (const c of candidates) {
    const s = c.trim();
    if (!s.startsWith("{")) continue;
    try {
      const obj = JSON.parse(s) as { claimToken?: unknown; error?: unknown };
      if (typeof obj.claimToken === "string") return { claimToken: obj.claimToken, error: null };
      if (typeof obj.error === "string") error = obj.error;
    } catch {
      // not JSON
    }
  }
  return { claimToken: null, error: error ?? (res.ok ? "The scan didn't finish. Try again." : "We couldn't scan that site.") };
}

function actionError(data: unknown): string | null {
  if (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string") return (data as { error: string }).error;
  return null;
}

/** Quiet text stepper: current step in foreground, the rest muted. */
function Stepper({ labels, current }: { labels: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label={`Step ${current} of ${labels.length}`}>
      {labels.map((label, i) => (
        <li key={label} aria-current={i + 1 === current ? "step" : undefined} className={cn("flex items-center gap-2", i + 1 === current ? "font-medium text-foreground" : "text-muted-foreground")}>
          <span
            className={cn(
              "flex size-5 items-center justify-center rounded-full border text-xs tabular-nums",
              i + 1 === current ? "border-primary bg-primary text-primary-foreground" : "border-border",
            )}
          >
            {i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

type Step = "scan" | "claiming" | "schedule" | "llm";

export default function Onboarding({ loaderData }: Route.ComponentProps) {
  const { claim, plan, llm } = loaderData;
  const navigate = useNavigate();
  const claimFetcher = useFetcher<OnboardingAction>();
  const scheduleFetcher = useFetcher<OnboardingAction>();
  const [step, setStep] = useState<Step>(claim ? "claiming" : "scan");
  const [site, setSite] = useState<ClaimedSite | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const started = useRef(false);
  const needsModel = plan.requiresOwnModel && !llm;
  const totalSteps = needsModel ? 3 : 2;
  const stepIndex = step === "scan" || step === "claiming" ? 1 : step === "schedule" ? 2 : 3;

  const submitClaim = useCallback(
    (token: string) => {
      setStep("claiming");
      claimFetcher.submit({ intent: "claim", claimToken: token, timezone: browserTimezone() }, { method: "post" });
    },
    [claimFetcher],
  );

  useEffect(() => {
    if (claim && !started.current) {
      started.current = true;
      submitClaim(claim);
    }
  }, [claim, submitClaim]);

  useEffect(() => {
    const d = claimFetcher.data;
    if (claimFetcher.state !== "idle" || !d) return;
    if (d.ok && d.intent === "claim") {
      setSite(d.site);
      setStep("schedule");
    } else if (!d.ok) {
      setScanError(d.error);
      setStep("scan");
    }
  }, [claimFetcher.state, claimFetcher.data]);

  const finish = useCallback(() => {
    if (loaderData.upgradePlan) navigate(`/dashboard/billing?upgrade=${loaderData.upgradePlan}`, { replace: true });
    else navigate(site ? `/dashboard/sites/${site.id}` : "/dashboard", { replace: true });
  }, [navigate, site, loaderData.upgradePlan]);

  useEffect(() => {
    const d = scheduleFetcher.data;
    if (scheduleFetcher.state !== "idle" || !d?.ok) return;
    if (needsModel) setStep("llm");
    else finish();
  }, [scheduleFetcher.state, scheduleFetcher.data, needsModel, finish]);

  async function onScan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setScanError(null);
    const url = String(new FormData(e.currentTarget).get("url") ?? "").trim();
    if (!url) return;
    setScanning(true);
    try {
      const res = await fetch("/api/analyze", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ url, turnstileToken: await getTurnstileToken() }) });
      const { claimToken, error } = await readClaimToken(res);
      if (!claimToken) {
        setScanError(error);
        return;
      }
      submitClaim(claimToken);
    } catch {
      setScanError("Network error. Check your connection and try again.");
    } finally {
      setScanning(false);
    }
  }

  const stepLabels = needsModel ? ["Scan your site", "Pick a schedule", "Connect your AI"] : ["Scan your site", "Pick a schedule"];
  const scheduleError = actionError(scheduleFetcher.data);

  return (
    <main className="flex min-h-svh flex-col items-center bg-background px-4 py-12">
      <div className="flex w-full max-w-xl flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <Wordmark to="/dashboard" />
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
            <Link to="/dashboard">Skip to dashboard</Link>
          </Button>
        </div>
        <Stepper labels={stepLabels.slice(0, totalSteps)} current={stepIndex} />

        {step === "scan" ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl font-semibold">Which site gets a blog?</CardTitle>
              <CardDescription>We read a few pages to learn your niche, audience and tone, then plan your first topics.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <form className="flex flex-col gap-2 sm:flex-row" onSubmit={onScan}>
                <Input className="flex-1" name="url" placeholder="yourshop.com" inputMode="url" autoComplete="url" required maxLength={300} aria-label="Your website" />
                <Button type="submit" disabled={scanning}>
                  {scanning ? <Spinner /> : null}
                  {scanning ? "Scanning…" : "Scan my site"}
                </Button>
              </form>
              {scanning ? <p className="text-sm text-muted-foreground">This takes up to a minute.</p> : null}
              {scanError ? <FormNote kind="error">{scanError}</FormNote> : null}
            </CardContent>
          </Card>
        ) : null}

        {step === "claiming" ? (
          <Card aria-live="polite">
            <CardContent className="flex items-center gap-3 text-sm text-muted-foreground">
              <Spinner />
              <span>Setting up your blog from the scan…</span>
            </CardContent>
          </Card>
        ) : null}

        {step === "schedule" && site ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl font-semibold">When should posts go live?</CardTitle>
              <CardDescription>
                Your blog <span className="font-medium text-foreground">{site.blogTitle}</span> for {site.domain} is ready. Pick a rhythm. You can change it any time.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <scheduleFetcher.Form method="post" className="flex flex-col gap-6">
                <input type="hidden" name="intent" value="schedule" />
                <input type="hidden" name="siteId" value={site.id} />
                <ScheduleFields initial={site.schedule} mode={site.mode} autopilotAllowed={plan.autopilot} postsPerMonth={plan.postsPerMonth} />
                {scheduleError ? <FormNote kind="error">{scheduleError}</FormNote> : null}
                <div>
                  <Button type="submit" disabled={scheduleFetcher.state !== "idle"}>
                    {scheduleFetcher.state !== "idle" ? <Spinner /> : null}
                    Continue
                  </Button>
                </div>
              </scheduleFetcher.Form>
            </CardContent>
          </Card>
        ) : null}

        {step === "llm" ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl font-semibold">Connect your AI</CardTitle>
              <CardDescription>On the free plan, posts are written with your own model. Paid plans include ours.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <LlmForm action="/onboarding" current={llm} required submitLabel="Save and finish" onSaved={finish} />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={finish}>
                  I'll do this later
                </Button>
                <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                  <Link to="/dashboard/billing">See paid plans</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
