// Owner: auth-dashboard agent. Schedule picker used by onboarding and the site Schedule tab.
// Renders form fields: days (repeated), time, timezone, mode.
import { useMemo, useState } from "react";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet, FieldTitle } from "~/components/ui/field";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export interface ScheduleValue {
  days: number[];
  time: string;
  timezone: string;
}

function timezoneList(current: string): string[] {
  let zones: string[] = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = ["UTC"];
  }
  if (!zones.includes("UTC")) zones = ["UTC", ...zones];
  if (current && !zones.includes(current)) zones = [current, ...zones];
  return zones;
}

/** Half-hour slots, plus the saved time if it falls between them. Values stay HH:MM (24h) for the server. */
function timeList(current: string): string[] {
  const slots: string[] = [];
  for (let h = 0; h < 24; h++) for (const m of ["00", "30"]) slots.push(`${String(h).padStart(2, "0")}:${m}`);
  if (/^\d{2}:\d{2}$/.test(current) && !slots.includes(current)) {
    slots.push(current);
    slots.sort();
  }
  return slots;
}

export function ScheduleFields({
  initial,
  mode,
  autopilotAllowed,
  postsPerMonth,
}: {
  initial: ScheduleValue;
  mode: "approval" | "autopilot";
  autopilotAllowed: boolean;
  postsPerMonth?: number;
}) {
  const [days, setDays] = useState<number[]>(initial.days);
  const [timezone, setTimezone] = useState(initial.timezone);
  const [time, setTime] = useState(initial.time);
  const zones = useMemo(() => timezoneList(timezone), [timezone]);
  const times = useMemo(() => timeList(initial.time), [initial.time]);
  const perMonth = Math.round(days.length * 4.3);

  return (
    <FieldGroup>
      <FieldSet>
        <FieldLegend variant="label">Publish on</FieldLegend>
        <ToggleGroup
          type="multiple"
          variant="outline"
          spacing={1}
          className="flex-wrap"
          value={days.map(String)}
          onValueChange={(v) => setDays(v.map(Number).sort((a, b) => a - b))}
        >
          {DAY_SHORT.map((label, d) => (
            <ToggleGroupItem
              key={d}
              value={String(d)}
              aria-label={DAY_LONG[d]}
              className="w-12 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {days.map((d) => (
          <input key={d} type="hidden" name="days" value={d} />
        ))}
        <FieldDescription>
          About {perMonth} posts a month
          {postsPerMonth != null && perMonth > postsPerMonth ? `. Your plan covers ${postsPerMonth}; extra slots wait for the next period.` : null}
        </FieldDescription>
      </FieldSet>

      <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <Field>
          <FieldLabel htmlFor="schedule-time">Time</FieldLabel>
          <Select name="time" value={time} onValueChange={setTime} required>
            <SelectTrigger id="schedule-time" className="w-full">
              <SelectValue placeholder="Pick a time" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {times.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="schedule-timezone">Timezone</FieldLabel>
          <Select name="timezone" value={timezone} onValueChange={setTimezone}>
            <SelectTrigger id="schedule-timezone" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {zones.map((z) => (
                <SelectItem key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <FieldSet>
        <FieldLegend variant="label">When a draft is ready</FieldLegend>
        <RadioGroup name="mode" defaultValue={mode} className="grid gap-2 sm:grid-cols-2">
          <FieldLabel htmlFor="schedule-mode-approval">
            <Field orientation="horizontal">
              <RadioGroupItem value="approval" id="schedule-mode-approval" />
              <FieldContent>
                <FieldTitle>I approve each post</FieldTitle>
                <FieldDescription>Drafts arrive 48 hours early. Nothing goes live without your OK.</FieldDescription>
              </FieldContent>
            </Field>
          </FieldLabel>
          <FieldLabel htmlFor="schedule-mode-autopilot">
            <Field orientation="horizontal" data-disabled={!autopilotAllowed || undefined}>
              <RadioGroupItem value="autopilot" id="schedule-mode-autopilot" disabled={!autopilotAllowed} />
              <FieldContent>
                <FieldTitle>Autopilot</FieldTitle>
                <FieldDescription>{autopilotAllowed ? "Posts publish on schedule. You can still edit or unpublish." : "Not included in your plan."}</FieldDescription>
              </FieldContent>
            </Field>
          </FieldLabel>
        </RadioGroup>
      </FieldSet>
    </FieldGroup>
  );
}

/** Server-side: read the fields rendered above. Validation happens in server/sites.ts. */
export function readScheduleForm(form: FormData) {
  return {
    schedule: {
      days: form.getAll("days").map((d) => Number(d)),
      time: String(form.get("time") ?? ""),
      timezone: String(form.get("timezone") ?? ""),
    },
    mode: String(form.get("mode") ?? "approval"),
  };
}
