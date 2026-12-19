// Owner: auth-dashboard agent. Bring-your-own model form (onboarding step 3 + settings).
// Posts intent "test-llm" / "save-llm" / "delete-llm" to the given route action.
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import type { LlmActionData } from "../../../server/sites";
import { FormNote, Spinner } from "./AuthForm";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";

/** Common OpenAI-compatible providers. Picking one fills the base URL; "Other" lets people type their own. */
export const PROVIDERS = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { id: "together", name: "Together AI", baseUrl: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo" },
  { id: "fireworks", name: "Fireworks", baseUrl: "https://api.fireworks.ai/inference/v1", model: "accounts/fireworks/models/llama-v3p3-70b-instruct" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", model: "mistral-small-latest" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
] as const;

/** Kept for callers that list the known URLs. */
export const BASE_URL_PRESETS = PROVIDERS.map((p) => p.baseUrl);

const OTHER = "other";

export interface LlmSummaryView {
  baseUrl: string;
  model: string;
  keyHint: string;
}

export type { LlmActionData };

export function LlmForm({
  action,
  current,
  required,
  submitLabel = "Save",
  onSaved,
  allowDelete = false,
}: {
  action: string;
  current: LlmSummaryView | null;
  required: boolean;
  submitLabel?: string;
  onSaved?: () => void;
  allowDelete?: boolean;
}) {
  const fetcher = useFetcher<LlmActionData>();
  const busy = fetcher.state !== "idle";
  const pendingIntent = busy ? fetcher.formData?.get("intent") : null;
  const data = fetcher.data;
  const savedRef = useRef(false);
  const [providerId, setProviderId] = useState<string>(() => (current ? (PROVIDERS.find((p) => p.baseUrl === current.baseUrl)?.id ?? OTHER) : PROVIDERS[0].id));
  const provider = PROVIDERS.find((p) => p.id === providerId);
  const [customUrl, setCustomUrl] = useState(current && !provider ? current.baseUrl : "");
  const baseUrl = provider ? provider.baseUrl : customUrl;

  useEffect(() => {
    if (fetcher.state === "idle" && data?.ok && data.intent === "save-llm" && !savedRef.current) {
      savedRef.current = true;
      onSaved?.();
    }
    if (fetcher.state !== "idle") savedRef.current = false;
  }, [fetcher.state, data, onSaved]);

  return (
    <fetcher.Form method="post" action={action}>
      <FieldGroup className="gap-4">
        <p className="text-sm text-muted-foreground">
          Connect any OpenAI-compatible API. We call it only to write your posts. Your key is encrypted and never shown again.
          {required ? <span className="text-foreground"> Required on the free plan.</span> : null}
        </p>
        <Field>
          <FieldLabel htmlFor="llm-provider">Provider</FieldLabel>
          <Select value={providerId} onValueChange={setProviderId}>
            <SelectTrigger id="llm-provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROVIDERS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
              <SelectItem value={OTHER}>Other OpenAI-compatible API</SelectItem>
            </SelectContent>
          </Select>
          {provider ? <FieldDescription>Uses {provider.baseUrl}</FieldDescription> : null}
        </Field>
        {provider ? (
          <input type="hidden" name="baseUrl" value={baseUrl} />
        ) : (
          <Field>
            <FieldLabel htmlFor="llm-base-url">Base URL</FieldLabel>
            <Input
              id="llm-base-url"
              name="baseUrl"
              type="url"
              inputMode="url"
              placeholder="https://api.example.com/v1"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              required
              autoComplete="off"
              spellCheck={false}
            />
            <FieldDescription>Must start with https:// and be reachable from the internet</FieldDescription>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="llm-api-key">API key</FieldLabel>
          <Input
            id="llm-api-key"
            name="apiKey"
            type="password"
            placeholder={current ? `Saved key ${current.keyHint}. Leave blank to keep it.` : "Paste your key"}
            required={!current}
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="llm-model">Model</FieldLabel>
          <Input id="llm-model" name="model" placeholder={provider ? `For example ${provider.model}` : "Model name, as your provider spells it"} defaultValue={current?.model ?? ""} required autoComplete="off" spellCheck={false} />
        </Field>

        {data && fetcher.state === "idle" ? (
          data.ok ? (
            <FormNote>{data.intent === "test-llm" ? "Connected. The model answered." : data.intent === "delete-llm" ? "Model removed." : "Saved and connected."}</FormNote>
          ) : (
            <FormNote kind="error">{data.error}</FormNote>
          )
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" name="intent" value="save-llm" disabled={busy}>
            {pendingIntent === "save-llm" ? <Spinner /> : null}
            {submitLabel}
          </Button>
          <Button type="submit" variant="outline" name="intent" value="test-llm" disabled={busy}>
            {pendingIntent === "test-llm" ? <Spinner /> : null}
            Test connection
          </Button>
          {allowDelete && current ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="ghost" className="ml-auto text-destructive hover:text-destructive" disabled={busy}>
                  {pendingIntent === "delete-llm" ? <Spinner /> : null}
                  Remove
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove your model?</AlertDialogTitle>
                  <AlertDialogDescription>{required ? "Without a model, posts on the free plan stop being written." : "Posts will be written with our model instead."}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => fetcher.submit({ intent: "delete-llm" }, { method: "post", action })}>
                    Remove
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </div>
      </FieldGroup>
    </fetcher.Form>
  );
}
