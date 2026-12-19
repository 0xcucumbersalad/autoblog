// Owner: integrations-ui agent. "Embed on your site" section: snippet from docs-api-contract.md with a key filled in.
import { useState } from "react";
import { Link } from "react-router";
import type { ApiKeyView } from "../../../server/integrations/keys";
import { Section } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Label } from "~/components/ui/label";
import { CodeBlock } from "./shared";

export const KEY_PLACEHOLDER = "PASTE_YOUR_KEY";

export function embedSnippet(appUrl: string, key: string): string {
  return `<div data-autoblog data-key="${key}" data-limit="6" data-layout="list"></div>\n<script src="${appUrl}/embed.js" async></script>`;
}

const GUIDES = [
  { to: "/docs/wordpress", label: "WordPress" },
  { to: "/docs/webflow", label: "Webflow" },
  { to: "/docs/shopify", label: "Shopify" },
  { to: "/docs/embed", label: "Any site" },
];

export function EmbedSection({ appUrl, keys, freshKeys }: { appUrl: string; keys: ApiKeyView[]; freshKeys: Record<string, string> }) {
  const newest = keys.find((k) => freshKeys[k.id]) ?? keys[0];
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const selected = keys.find((k) => k.id === picked) ?? newest;
  const full = selected ? freshKeys[selected.id] : undefined;

  return (
    <Section title="Embed on your site" description="Paste this where your posts should appear. It picks up your page's font and colors.">
      {keys.length === 0 ? (
        <p className="text-sm text-muted-foreground">Create an API key above to get your embed snippet.</p>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor="embed-key">Key</Label>
            <Select value={selected?.id} onValueChange={setPicked}>
              <SelectTrigger id="embed-key" className="w-full">
                <SelectValue placeholder="Choose a key" />
              </SelectTrigger>
              <SelectContent>
                {keys.map((k) => (
                  <SelectItem key={k.id} value={k.id}>
                    {k.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <CodeBlock code={embedSnippet(appUrl, full ?? KEY_PLACEHOLDER)} label="HTML" copyLabel="Copy snippet" what="embed snippet" />
          {!full && selected ? (
            <p className="text-sm text-muted-foreground">
              Replace {KEY_PLACEHOLDER} with your {selected.name} key, which starts with {selected.prefix}. We only show a key once, when you create it. Lost it? Create a new
              key and revoke the old one.
            </p>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-muted-foreground">Step-by-step guides</span>
        {GUIDES.map((g) => (
          <Button key={g.to} asChild variant="link" className="h-auto p-0">
            <Link to={g.to}>{g.label}</Link>
          </Button>
        ))}
      </div>
    </Section>
  );
}
