// Owner: integrations-ui agent. "Content API" section: base URL + example request.
import { Link } from "react-router";
import { Section } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { CodeBlock, CopyButton } from "./shared";

export function curlExample(baseUrl: string, key: string): string {
  return `curl "${baseUrl}/posts?limit=10" \\\n  -H "Authorization: Bearer ${key}"`;
}

export function ContentApiSection({ appUrl, sampleKey }: { appUrl: string; sampleKey: string }) {
  const baseUrl = `${appUrl.replace(/\/+$/, "")}/api/v1`;
  return (
    <Section
      title="Content API"
      description="Read your published posts as JSON to show them anywhere or import them into another system."
      actions={
        <Button asChild variant="link" className="h-auto p-0">
          <Link to="/docs/posts">Posts endpoint reference</Link>
        </Button>
      }
    >
      <div className="grid gap-1">
        <span className="text-sm text-muted-foreground">Base URL</span>
        <div className="flex items-center gap-1">
          <span className="text-sm break-all text-foreground">{baseUrl}</span>
          <CopyButton text={baseUrl} what="base URL" />
        </div>
      </div>
      <CodeBlock code={curlExample(baseUrl, sampleKey)} label="List your latest posts" what="curl example" />
    </Section>
  );
}
