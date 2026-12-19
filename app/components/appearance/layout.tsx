// Owner: appearance-ui agent. Template picker + layout/style rows for the Blog appearance page.
import { useId, type ReactNode } from "react";
import { RotateCcwIcon } from "lucide-react";
import type { BlogTemplate } from "../../../shared/theme";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { TEMPLATES } from "./form";

/** Hand-drawn wireframes. Neutral: everything is currentColor at low opacity (no theme colors). */
function TemplateThumb({ template }: { template: BlogTemplate }) {
  const text = { fill: "currentColor", opacity: 0.4 } as const;
  const block = { fill: "currentColor", opacity: 0.14 } as const;
  const header = (
    <>
      <rect x="8" y="7" width="22" height="4" rx="1" {...text} />
      <rect x="84" y="8" width="10" height="2" rx="1" {...text} />
      <rect x="98" y="8" width="14" height="2" rx="1" {...text} />
      <rect x="0" y="17" width="120" height="0.75" {...block} />
    </>
  );
  let body: ReactNode;
  if (template === "minimal") {
    body = [0, 1, 2].map((i) => (
      <g key={i} transform={`translate(0 ${24 + i * 17})`}>
        <rect x="32" y="0" width="48" height="3.5" rx="1" {...text} />
        <rect x="32" y="6" width="56" height="2" rx="1" {...block} />
        <rect x="32" y="10" width="40" height="2" rx="1" {...block} />
      </g>
    ));
  } else if (template === "magazine") {
    body = (
      <>
        <rect x="8" y="23" width="62" height="28" rx="2" {...block} />
        <rect x="76" y="25" width="36" height="3.5" rx="1" {...text} />
        <rect x="76" y="31" width="32" height="2" rx="1" {...block} />
        <rect x="76" y="35" width="28" height="2" rx="1" {...block} />
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(${8 + i * 36} 57)`}>
            <rect x="0" y="0" width="32" height="12" rx="1.5" {...block} />
            <rect x="0" y="15" width="26" height="2.5" rx="1" {...text} />
          </g>
        ))}
      </>
    );
  } else if (template === "cards") {
    body = [0, 1, 2, 3, 4, 5].map((i) => (
      <g key={i} transform={`translate(${8 + (i % 3) * 36} ${23 + Math.floor(i / 3) * 27})`}>
        <rect x="0" y="0" width="32" height="23" rx="2" {...block} />
        <rect x="3" y="15" width="22" height="2.5" rx="1" {...text} />
        <rect x="3" y="19" width="16" height="1.5" rx="0.75" {...text} />
      </g>
    ));
  } else {
    body = (
      <>
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(0 ${24 + i * 17})`}>
            <rect x="8" y="0" width="56" height="3.5" rx="1" {...text} />
            <rect x="8" y="6" width="68" height="2" rx="1" {...block} />
            <rect x="8" y="10" width="50" height="2" rx="1" {...block} />
          </g>
        ))}
        <rect x="86" y="23" width="26" height="48" rx="2" {...block} />
        <rect x="90" y="28" width="16" height="2.5" rx="1" {...text} />
        <rect x="90" y="34" width="14" height="2" rx="1" {...text} />
        <rect x="90" y="39" width="18" height="2" rx="1" {...text} />
      </>
    );
  }
  return (
    <svg viewBox="0 0 120 78" aria-hidden="true" className="aspect-[120/78] w-full rounded-md border bg-background text-muted-foreground">
      {header}
      {body}
    </svg>
  );
}

export function TemplatePicker({ value, onChange }: { value: BlogTemplate; onChange: (t: BlogTemplate) => void }) {
  const base = useId();
  return (
    <RadioGroup aria-label="Template" value={value} onValueChange={(v) => onChange(v as BlogTemplate)} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {TEMPLATES.map((t) => {
        const id = `${base}-${t.value}`;
        return (
          <Label
            key={t.value}
            htmlFor={id}
            className="flex cursor-pointer flex-col items-stretch gap-3 rounded-lg border p-3 font-normal leading-normal transition-colors hover:bg-muted/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:ring-1 has-[[data-state=checked]]:ring-primary"
          >
            <TemplateThumb template={t.value} />
            <span className="flex items-center gap-2">
              <RadioGroupItem id={id} value={t.value} />
              <span className="font-medium text-foreground">{t.label}</span>
            </span>
            <span className="text-sm text-muted-foreground">{t.description}</span>
          </Label>
        );
      })}
    </RadioGroup>
  );
}

/** One layout/style setting: label, control, "Detected: …" note, reset button while overridden. */
export function StyleRow({
  label,
  htmlFor,
  note,
  overridden,
  onReset,
  children,
}: {
  label: string;
  htmlFor?: string;
  note: ReactNode;
  overridden: boolean;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      {htmlFor ? <Label htmlFor={htmlFor}>{label}</Label> : <span className="text-sm leading-none font-medium text-foreground">{label}</span>}
      <div className="flex flex-wrap items-center gap-2">
        {children}
        {overridden ? (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Use detected ${label.toLowerCase()}`} title="Use detected" onClick={onReset}>
            <RotateCcwIcon strokeWidth={1.5} />
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">{note}</p>
    </div>
  );
}

/** Single-choice toggle group over a label map. */
export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: Record<T, string>; value: T; onChange: (v: T) => void }) {
  return (
    <ToggleGroup type="single" variant="outline" aria-label={label} value={value} onValueChange={(v) => v && onChange(v as T)}>
      {(Object.keys(options) as T[]).map((k) => (
        <ToggleGroupItem key={k} value={k}>
          {options[k]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
