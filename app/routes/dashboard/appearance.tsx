// Owner: appearance-ui agent. /dashboard/sites/:siteId/appearance
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Form, data, useFetcher, useNavigation } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/appearance";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { actionFailure, rethrowAsResponse } from "../../../server/sites";
import { blogUrlFor, getSiteTheme, hostOf, parsePreviewPage, previewHtml, redetectBrand, resetOverrides, saveOverrides } from "../../../server/site-theme";
import { GOOGLE_FONTS, MAX_FOOTER, MAX_LOGO_TEXT, MAX_NAV, SYSTEM_FONT, googleFontsHref, resolveTheme } from "../../../server/site-theme/engine";
import type { BrandLink } from "../../../shared/theme";
import { PageHeader, StatusText } from "~/components/app/primitives";
import { Notice, Spinner } from "~/components/app/shell/notice";
import { PREVIEW_DEBOUNCE_MS, createDebouncer } from "~/components/appearance/debounce";
import { ColorField, DetectedSummary, LinkRows, SwitchRow } from "~/components/appearance/fields";
import {
  BUTTON_LABELS,
  COLOR_LABELS,
  DENSITY_LABELS,
  HEADER_TONE_LABELS,
  HEADING_WEIGHTS,
  LOGO_POSITION_LABELS,
  PAGE_WIDTH_LABELS,
  TEMPLATES,
  colorAdjustments,
  fontLabel,
  fromOverrides,
  previewOverrides,
  siteKindLabel,
  styleDetected,
  styleValues,
  toOverrides,
  withoutStyle,
  type AppearanceForm,
  type ColorKey,
  type HeadingWeight,
  type Radius,
  type StyleKey,
} from "~/components/appearance/form";
import { Choice, StyleRow, TemplatePicker } from "~/components/appearance/layout";
import { PreviewPanel, type PreviewPage } from "~/components/appearance/PreviewPanel";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "~/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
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

export const meta: Route.MetaFunction = () => [{ title: "Blog appearance · AutoBlog" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const { orgId } = await requireAuth(request, env);
  const db = getDb(env);
  const view = await getSiteTheme(db, orgId, params.siteId).catch(rethrowAsResponse);
  const [initialPreview, blogUrl] = await Promise.all([
    // First paint shows the saved look; later previews come from the `preview` intent.
    previewHtml(env, db, orgId, view.site.id, view.theme.overrides, "index").catch(() => null),
    blogUrlFor(env, db, view.site),
  ]);
  return {
    site: { id: view.site.id, domain: hostOf(view.site.domain), blogTitle: view.site.blogTitle },
    theme: view.theme,
    initialPreview,
    blogUrl,
    now: Date.now(),
  };
}

type Intent = "save" | "redetect" | "reset" | "preview";
type SavingIntent = Exclude<Intent, "preview">;

function parseOverrides(form: FormData): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(String(form.get("overrides") ?? "{}")) };
  } catch {
    return { ok: false };
  }
}

export async function action({ request, params }: Route.ActionArgs) {
  const { orgId } = await requireAuth(request, env);
  const db = getDb(env);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "") as Intent;
  try {
    if (intent === "preview") {
      // Renders unsaved settings for the preview iframe. Never saves.
      const input = parseOverrides(form);
      if (!input.ok) return data({ ok: false as const, intent, error: "Settings are invalid." }, { status: 400 });
      const page = parsePreviewPage(form.get("page"));
      const html = await previewHtml(env, db, orgId, params.siteId, input.value, page);
      return { ok: true as const, intent, page, html };
    }
    if (intent === "save") {
      const input = parseOverrides(form);
      if (!input.ok) return data({ ok: false as const, intent, error: "Settings are invalid." }, { status: 400 });
      await saveOverrides(env, db, orgId, params.siteId, input.value);
      return { ok: true as const, intent };
    }
    if (intent === "redetect") {
      await redetectBrand(env, db, orgId, params.siteId);
      return { ok: true as const, intent };
    }
    if (intent === "reset") {
      await resetOverrides(env, db, orgId, params.siteId);
      return { ok: true as const, intent };
    }
    return data({ ok: false as const, intent, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    const f = actionFailure(e);
    return data({ ok: false as const, intent, error: f.error }, { status: f.status });
  }
}

// ---------------------------------------------------------------- UI

const DETECTED = "__detected";
const OK_MESSAGE: Record<SavingIntent, string> = {
  save: "Saved. Your blog shows the new look within a minute.",
  redetect: "Checked your site again and updated what we matched.",
  reset: "Back to what we detected from your site.",
};

function SettingsCard({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
  );
}

function FontSelect({ id, label, value, detected, onChange }: { id: string; label: string; value: string | undefined; detected: string | null; onChange: (v: string | undefined) => void }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ?? DETECTED} onValueChange={(v) => onChange(v === DETECTED ? undefined : v)}>
        <SelectTrigger id={id} className="w-full sm:w-72">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DETECTED}>Same as my site{detected ? ` (${fontLabel(detected)})` : ""}</SelectItem>
          <SelectItem value={SYSTEM_FONT}>System</SelectItem>
          <SelectSeparator />
          {GOOGLE_FONTS.map((f) => (
            <SelectItem key={f} value={f}>
              {f}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ResetDialog({ busy }: { busy: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" disabled={busy}>
          {busy ? "Resetting…" : "Reset to detected"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reset to what we detected?</AlertDialogTitle>
          <AlertDialogDescription>Your template, logo, colors, fonts, style and links go back to what we found on your site. Your posts aren't affected.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Form method="post" onSubmit={() => setOpen(false)}>
            <input type="hidden" name="intent" value="reset" />
            <Button type="submit" className="w-full sm:w-auto">
              Reset
            </Button>
          </Form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function previewKey(page: PreviewPage, overrides: string) {
  return `${page}:${overrides}`;
}

/** Fetches server-rendered preview HTML for the current (unsaved) settings, debounced. */
function useBlogPreview(overrides: string, page: PreviewPage, initial: string | null) {
  const fetcher = useFetcher<typeof action>();
  const [shown, setShown] = useState<Partial<Record<PreviewPage, { key: string; html: string }>>>(() =>
    initial ? { index: { key: previewKey("index", overrides), html: initial } } : {},
  );
  const [error, setError] = useState<string | null>(null);
  const requested = useRef<{ page: PreviewPage; key: string } | null>(null);
  const debouncer = useMemo(() => createDebouncer(PREVIEW_DEBOUNCE_MS), []);
  const key = previewKey(page, overrides);
  const current = shown[page];
  const upToDate = current?.key === key;

  useEffect(() => {
    if (upToDate) {
      debouncer.cancel();
      return;
    }
    debouncer.schedule(() => {
      requested.current = { page, key };
      fetcher.submit({ intent: "preview", page, overrides }, { method: "post", defaultShouldRevalidate: false });
    });
    // fetcher identity changes every render; the key captures everything that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, upToDate, debouncer]);

  useEffect(() => () => debouncer.cancel(), [debouncer]);

  useEffect(() => {
    const d = fetcher.data;
    const req = requested.current;
    if (!d || d.intent !== "preview" || !req) return;
    if (d.ok && "html" in d) {
      setShown((s) => ({ ...s, [req.page]: { key: req.key, html: d.html } }));
      setError(null);
    } else if (!d.ok) setError(d.error);
  }, [fetcher.data]);

  return { html: current?.html ?? null, loading: !upToDate, error };
}

export default function Appearance({ loaderData, actionData }: Route.ComponentProps) {
  const { site, theme, initialPreview, blogUrl, now } = loaderData;
  const detected = theme.detected;
  const [form, setForm] = useState<AppearanceForm>(() => fromOverrides(theme.overrides));
  const set = (patch: Partial<AppearanceForm>) => setForm((f) => ({ ...f, ...patch }));
  const clear = (...keys: StyleKey[]) => setForm((f) => ({ ...f, ...Object.fromEntries(keys.map((k) => [k, undefined])) }));

  // After a successful save/reset, re-sync with what's stored. On errors the form keeps the owner's edits.
  useEffect(() => {
    if (actionData?.ok && (actionData.intent === "save" || actionData.intent === "reset")) setForm(fromOverrides(theme.overrides));
  }, [actionData, theme.overrides]);

  const nav = useNavigation();
  const pending = nav.state !== "idle" ? String(nav.formData?.get("intent") ?? "") : "";

  const payload = useMemo(() => toOverrides(form), [form]);
  const dirty = JSON.stringify(payload) !== JSON.stringify(toOverrides(fromOverrides(theme.overrides)));
  const lenient = useMemo(() => previewOverrides(form), [form]);
  const resolved = useMemo(() => resolveTheme({ detected, overrides: lenient }, site.blogTitle), [detected, lenient, site.blogTitle]);
  // What the engine picks on its own (no layout/style overrides): shown as "Detected" / "Auto".
  const auto = useMemo(() => styleValues(resolveTheme({ detected, overrides: withoutStyle(lenient) }, site.blogTitle)), [detected, lenient, site.blogTitle]);
  const seen = styleDetected(detected);
  const adjustments = colorAdjustments(payload, resolved);
  const fontHref = googleFontsHref([form.headingFont, form.bodyFont]);

  const [page, setPage] = useState<PreviewPage>("index");
  const preview = useBlogPreview(JSON.stringify(lenient), page, initialPreview);

  const navLinks: BrandLink[] = form.nav ?? detected?.nav ?? [];
  const footerLinks: BrandLink[] = form.footer ?? detected?.footer ?? [];
  const detectedColor = (k: ColorKey) => detected?.colors[k] ?? null;
  const colorValue = (k: ColorKey) => form[k] ?? detectedColor(k) ?? (k === "accent" ? resolved.colors.accent : k === "background" ? resolved.colors.bg : resolved.colors.text);
  const shownLogo = form.hideLogo ? null : form.logoUrl.trim() || detected?.logoUrl || null;

  const note = (key: keyof typeof seen, label: string) => `${seen[key] ? "Detected" : "Default"}: ${label.toLowerCase()}`;
  const weightLabel = (w: HeadingWeight) => HEADING_WEIGHTS.find((h) => h.value === w)?.label ?? String(w);
  const kind = siteKindLabel(detected?.style?.siteKind);
  const templateLabel = TEMPLATES.find((t) => t.value === auto.template)?.label ?? auto.template;

  return (
    <>
      {fontHref ? <link rel="stylesheet" href={fontHref} /> : null}
      <PageHeader
        title="Blog appearance"
        description={`Matched to ${site.domain}. Change anything that doesn't look right.`}
        actions={
          <>
            {dirty ? <StatusText tone="attention">Unsaved changes</StatusText> : null}
            <Button type="submit" form="appearance-redetect" variant="outline" disabled={pending === "redetect"}>
              {pending === "redetect" ? <Spinner /> : null}
              {pending === "redetect" ? "Checking your site…" : "Re-detect from my site"}
            </Button>
            <Button type="submit" form="appearance-save" disabled={pending === "save"}>
              {pending === "save" ? <Spinner /> : null}
              {pending === "save" ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      />

      <Form id="appearance-redetect" method="post" className="hidden">
        <input type="hidden" name="intent" value="redetect" />
      </Form>

      <div className="grid gap-6">
        {actionData && actionData.intent !== "preview" ? (
          actionData.ok ? <Notice kind="ok">{OK_MESSAGE[actionData.intent]}</Notice> : <Notice kind="error">{actionData.error}</Notice>
        ) : null}

        {detected ? (
          <Card>
            <CardHeader>
              <CardTitle>What we found on {site.domain}</CardTitle>
            </CardHeader>
            <CardContent>
              <DetectedSummary detected={detected} now={now} />
            </CardContent>
          </Card>
        ) : (
          <Alert>
            <AlertTitle>We couldn't match your site's look yet</AlertTitle>
            <AlertDescription>Your blog uses a neutral design for now. Check your site again, or pick a template, logo, colors and fonts below.</AlertDescription>
            <AlertAction>
              <Button type="submit" form="appearance-redetect" size="sm" variant="outline" disabled={pending === "redetect"}>
                Re-detect from my site
              </Button>
            </AlertAction>
          </Alert>
        )}

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
          <Form id="appearance-save" method="post" className="grid gap-6">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="overrides" value={JSON.stringify(payload)} />

            <SettingsCard
              title="Template"
              description={
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    {form.template
                      ? `Auto would pick ${templateLabel}${auto.templateReason ? `: ${auto.templateReason}` : ""}`
                      : `Auto: ${auto.templateReason || templateLabel}`}
                  </span>
                  {kind ? <span>Detected: {kind}</span> : null}
                </span>
              }
            >
              <TemplatePicker value={form.template ?? auto.template} onChange={(t) => set({ template: t })} />
              {form.template ? (
                <div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => clear("template")}>
                    Use auto
                  </Button>
                </div>
              ) : null}
            </SettingsCard>

            <SettingsCard title="Layout and style">
              <div className="grid gap-6 sm:grid-cols-2">
                <StyleRow label="Header" note={note("headerTone", HEADER_TONE_LABELS[auto.headerTone])} overridden={form.headerTone !== undefined} onReset={() => clear("headerTone")}>
                  <Choice label="Header" options={HEADER_TONE_LABELS} value={form.headerTone ?? auto.headerTone} onChange={(v) => set({ headerTone: v })} />
                </StyleRow>
                <StyleRow
                  label="Logo position"
                  note={note("logoPosition", LOGO_POSITION_LABELS[auto.logoPosition])}
                  overridden={form.logoPosition !== undefined}
                  onReset={() => clear("logoPosition")}
                >
                  <Choice label="Logo position" options={LOGO_POSITION_LABELS} value={form.logoPosition ?? auto.logoPosition} onChange={(v) => set({ logoPosition: v })} />
                </StyleRow>
                <StyleRow label="Buttons" note={note("buttonVariant", BUTTON_LABELS[auto.buttonVariant])} overridden={form.buttonVariant !== undefined} onReset={() => clear("buttonVariant")}>
                  <Choice label="Buttons" options={BUTTON_LABELS} value={form.buttonVariant ?? auto.buttonVariant} onChange={(v) => set({ buttonVariant: v })} />
                </StyleRow>
                <StyleRow label="Corners" note={detected?.radius ? `Detected: ${detected.radius}` : "Default: soft"} overridden={form.radius !== undefined} onReset={() => set({ radius: undefined })}>
                  <ToggleGroup type="single" variant="outline" aria-label="Corners" value={form.radius ?? detected?.radius ?? "soft"} onValueChange={(v) => v && set({ radius: v as Radius })}>
                    <ToggleGroupItem value="square">Square</ToggleGroupItem>
                    <ToggleGroupItem value="soft">Soft</ToggleGroupItem>
                    <ToggleGroupItem value="round">Round</ToggleGroupItem>
                  </ToggleGroup>
                </StyleRow>
                <StyleRow
                  label="Headings"
                  htmlFor="heading-weight"
                  note={`${seen.headingWeight || seen.headingUppercase ? "Detected" : "Default"}: ${weightLabel(auto.headingWeight).toLowerCase()}${auto.headingUppercase ? ", uppercase" : ""}`}
                  overridden={form.headingWeight !== undefined || form.headingUppercase !== undefined}
                  onReset={() => clear("headingWeight", "headingUppercase")}
                >
                  <Select value={String(form.headingWeight ?? auto.headingWeight)} onValueChange={(v) => set({ headingWeight: Number(v) as HeadingWeight })}>
                    <SelectTrigger id="heading-weight" className="w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HEADING_WEIGHTS.map((w) => (
                        <SelectItem key={w.value} value={String(w.value)}>
                          {w.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="flex items-center gap-2">
                    <Switch id="heading-uppercase" checked={form.headingUppercase ?? auto.headingUppercase} onCheckedChange={(v) => set({ headingUppercase: v })} />
                    <Label htmlFor="heading-uppercase">Uppercase</Label>
                  </span>
                </StyleRow>
                <StyleRow label="Page width" note={note("pageWidth", PAGE_WIDTH_LABELS[auto.pageWidth])} overridden={form.pageWidth !== undefined} onReset={() => clear("pageWidth")}>
                  <Choice label="Page width" options={PAGE_WIDTH_LABELS} value={form.pageWidth ?? auto.pageWidth} onChange={(v) => set({ pageWidth: v })} />
                </StyleRow>
                <StyleRow label="Spacing" note={note("density", DENSITY_LABELS[auto.density])} overridden={form.density !== undefined} onReset={() => clear("density")}>
                  <Choice label="Spacing" options={DENSITY_LABELS} value={form.density ?? auto.density} onChange={(v) => set({ density: v })} />
                </StyleRow>
              </div>
            </SettingsCard>

            <SettingsCard title="Logo">
              <div className="grid gap-2">
                <Label htmlFor="logo-url">Logo image address</Label>
                <div className="flex items-center gap-3">
                  <Input
                    id="logo-url"
                    value={form.logoUrl}
                    placeholder={detected?.logoUrl ?? "https://yoursite.com/logo.svg"}
                    spellCheck={false}
                    inputMode="url"
                    disabled={form.hideLogo}
                    onChange={(e) => set({ logoUrl: e.target.value })}
                  />
                  {shownLogo ? (
                    <span className="flex h-9 w-24 shrink-0 items-center justify-center rounded-md border px-2">
                      <img src={shownLogo} alt="Logo preview" className="max-h-6 max-w-full object-contain" referrerPolicy="no-referrer" />
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">Leave empty to use the logo from your site.</p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="logo-text">Text logo</Label>
                <Input id="logo-text" value={form.logoText} maxLength={MAX_LOGO_TEXT} placeholder={detected?.logoText || site.blogTitle} onChange={(e) => set({ logoText: e.target.value })} />
                <p className="text-sm text-muted-foreground">Shown when there's no logo image.</p>
              </div>
              <SwitchRow id="hide-logo" label="Hide logo image" checked={form.hideLogo} onChange={(v) => set({ hideLogo: v })} />
            </SettingsCard>

            <SettingsCard title="Colors">
              <div className="grid gap-5 sm:grid-cols-2">
                {(["accent", "background", "text"] as const).map((k) => (
                  <ColorField
                    key={k}
                    label={COLOR_LABELS[k]}
                    value={colorValue(k)}
                    detected={detectedColor(k)}
                    overridden={form[k] !== undefined}
                    onChange={(hex) => set({ [k]: hex } as Partial<AppearanceForm>)}
                  />
                ))}
              </div>
              {adjustments.length ? (
                <Alert>
                  <AlertTitle>Adjusted for readability</AlertTitle>
                  <AlertDescription>
                    {adjustments.map((a) => (
                      <span key={a.key} className="block">
                        {a.label} {a.chosen} is hard to read against the other colors, so your blog uses {a.used} instead.
                      </span>
                    ))}
                  </AlertDescription>
                </Alert>
              ) : null}
            </SettingsCard>

            <SettingsCard title="Fonts">
              <FontSelect id="heading-font" label="Headings" value={form.headingFont} detected={detected?.fonts.heading ?? null} onChange={(v) => set({ headingFont: v })} />
              <FontSelect id="body-font" label="Body text" value={form.bodyFont} detected={detected?.fonts.body ?? null} onChange={(v) => set({ bodyFont: v })} />
            </SettingsCard>

            <SettingsCard title="Header links" description="Links back to your site, shown at the top of every blog page.">
              <SwitchRow id="hide-nav" label="Hide header links" checked={form.hideNav} onChange={(v) => set({ hideNav: v })} />
              {!form.hideNav ? <LinkRows legend="Header link" links={navLinks} max={MAX_NAV} onChange={(l) => set({ nav: l })} /> : null}
            </SettingsCard>

            <SettingsCard title="Footer links">
              <LinkRows legend="Footer link" links={footerLinks} max={MAX_FOOTER} onChange={(l) => set({ footer: l })} />
            </SettingsCard>

            <div>
              <ResetDialog busy={pending === "reset"} />
            </div>
          </Form>

          <aside className="lg:sticky lg:top-6">
            <PreviewPanel html={preview.html} loading={preview.loading} error={preview.error} page={page} onPageChange={setPage} blogUrl={blogUrl} />
          </aside>
        </div>
      </div>
    </>
  );
}
