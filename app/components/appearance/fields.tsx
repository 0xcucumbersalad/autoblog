// Owner: appearance-ui agent. Form controls for the Blog appearance page.
import { useEffect, useId, useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import type { BrandLink, DetectedBrand } from "../../../shared/theme";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { MAX_LABEL } from "../../../server/site-theme/engine";
import { fontLabel, normalizeHexInput, relativeTime } from "./form";

/** Native color input rendered as a swatch. */
export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-4 shrink-0 rounded-sm border", className)} style={{ background: color }} />;
}

export function ColorField({
  label,
  value,
  detected,
  overridden,
  onChange,
}: {
  label: string;
  /** Color currently in effect (override, else detected, else default). */
  value: string;
  detected: string | null;
  overridden: boolean;
  onChange: (hex: string | undefined) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const invalid = draft.trim() !== "" && normalizeHexInput(draft) === null;

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} color picker`}
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-1 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
        />
        <Input
          id={id}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          className="w-28"
          onChange={(e) => {
            setDraft(e.target.value);
            const hex = normalizeHexInput(e.target.value);
            if (hex) onChange(hex);
          }}
          onBlur={() => setDraft(value)}
        />
        {overridden && detected ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>
            Use detected
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">{detected ? `Detected: ${detected}` : "Not detected on your site"}</p>
    </div>
  );
}

export function LinkRows({
  legend,
  links,
  max,
  disabled,
  onChange,
}: {
  legend: string;
  links: BrandLink[];
  max: number;
  disabled?: boolean;
  onChange: (links: BrandLink[]) => void;
}) {
  const set = (i: number, patch: Partial<BrandLink>) => onChange(links.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <fieldset className="grid gap-2" disabled={disabled}>
      <legend className="sr-only">{legend}</legend>
      {links.length === 0 ? <p className="text-sm text-muted-foreground">No links yet.</p> : null}
      {links.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
          <Input aria-label={`${legend} ${i + 1} label`} placeholder="Label" value={l.label} maxLength={MAX_LABEL} onChange={(e) => set(i, { label: e.target.value })} />
          <Input
            aria-label={`${legend} ${i + 1} address`}
            placeholder="https://"
            value={l.href}
            spellCheck={false}
            inputMode="url"
            className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto"
            onChange={(e) => set(i, { href: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${l.label || `link ${i + 1}`}`}
            className="col-start-2 row-start-1 sm:col-start-auto"
            onClick={() => onChange(links.filter((_, j) => j !== i))}
          >
            <Trash2Icon strokeWidth={1.5} />
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button type="button" variant="ghost" size="sm" disabled={links.length >= max} onClick={() => onChange([...links, { label: "", href: "" }])}>
          <PlusIcon strokeWidth={1.5} />
          Add link
        </Button>
        <span className="text-sm text-muted-foreground">
          {links.length} of {max}
        </span>
      </div>
    </fieldset>
  );
}

export function SwitchRow({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

/** What the scan found on the owner's site. */
export function DetectedSummary({ detected, now }: { detected: DetectedBrand; now: number }) {
  const colors = [
    ["Accent", detected.colors.accent],
    ["Background", detected.colors.background],
    ["Text", detected.colors.text],
  ] as const;
  const fonts = [...new Set([detected.fonts.heading, detected.fonts.body].filter((f): f is string => !!f))];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
      {detected.logoUrl ? (
        <img src={detected.logoUrl} alt="Detected logo" className="h-7 max-w-[120px] object-contain" referrerPolicy="no-referrer" />
      ) : (
        <span className="font-medium text-foreground">{detected.logoText}</span>
      )}
      <span className="flex items-center gap-1.5" aria-label="Detected colors">
        {colors.map(([name, hex]) => (hex ? <Swatch key={name} color={hex} className="size-5" /> : null))}
        {colors.every(([, hex]) => !hex) ? <span className="text-muted-foreground">No colors found</span> : null}
        <span className="sr-only">{colors.map(([n, h]) => `${n} ${h ?? "not found"}`).join(", ")}</span>
      </span>
      <span className="text-muted-foreground">{fonts.length ? fonts.map(fontLabel).join(" and ") : "No fonts found"}</span>
      <span className="text-muted-foreground">
        {detected.nav.length} header link{detected.nav.length === 1 ? "" : "s"}
      </span>
      <span className="text-muted-foreground">Checked {relativeTime(detected.detectedAt, now)}</span>
    </div>
  );
}
