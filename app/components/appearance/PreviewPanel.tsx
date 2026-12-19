// Owner: appearance-ui agent. Live preview of the REAL blog (server-rendered HTML) in a sandboxed iframe.
// The iframe has an empty sandbox: no scripts, no same-origin access, no forms, no top navigation.
import { useEffect, useRef, useState } from "react";
import { ExternalLinkIcon, MonitorIcon, SmartphoneIcon } from "lucide-react";
import { StatusText } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";

export type PreviewPage = "index" | "post";
type Device = "desktop" | "mobile";

const FRAME_HEIGHT = 640;
const VIRTUAL_WIDTH: Record<Device, number> = { desktop: 1280, mobile: 390 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function PreviewPanel({
  html,
  loading,
  error,
  page,
  onPageChange,
  blogUrl,
}: {
  html: string | null;
  loading: boolean;
  error: string | null;
  page: PreviewPage;
  onPageChange: (p: PreviewPage) => void;
  blogUrl: string;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [frameRef, width] = useWidth<HTMLDivElement>();
  const virtual = VIRTUAL_WIDTH[device];
  // Desktop renders at a real desktop width and is scaled down to fit; mobile is shown at phone width.
  const scale = width ? Math.min(1, width / virtual) : 1;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-medium text-foreground">Preview</h2>
        <Button asChild variant="ghost" size="sm">
          <a href={blogUrl} target="_blank" rel="noreferrer">
            Open live blog
            <ExternalLinkIcon strokeWidth={1.5} />
          </a>
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={page} onValueChange={(v) => onPageChange(v === "post" ? "post" : "index")}>
          <TabsList>
            <TabsTrigger value="index">Blog home</TabsTrigger>
            <TabsTrigger value="post">Post page</TabsTrigger>
          </TabsList>
        </Tabs>
        <ToggleGroup type="single" variant="outline" size="sm" aria-label="Device" value={device} onValueChange={(v) => v && setDevice(v as Device)}>
          <ToggleGroupItem value="desktop">
            <MonitorIcon strokeWidth={1.5} />
            Desktop
          </ToggleGroupItem>
          <ToggleGroupItem value="mobile">
            <SmartphoneIcon strokeWidth={1.5} />
            Mobile
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div ref={frameRef} className="relative overflow-hidden rounded-lg border bg-muted" style={{ height: FRAME_HEIGHT }}>
        {html ? (
          <div className="mx-auto h-full overflow-hidden bg-background" style={{ width: virtual * scale }}>
            <iframe
              title={page === "post" ? "Preview of a post page" : "Preview of your blog home"}
              sandbox=""
              srcDoc={html}
              referrerPolicy="no-referrer"
              className="block border-0"
              style={{ width: virtual, height: FRAME_HEIGHT / scale, transform: `scale(${scale})`, transformOrigin: "top left" }}
            />
          </div>
        ) : (
          <div className="grid gap-4 p-6" aria-label="Loading preview">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
          </div>
        )}
      </div>

      <div className="min-h-5" aria-live="polite">
        {error ? <StatusText tone="error">{error}</StatusText> : loading && html ? <StatusText>Updating preview…</StatusText> : null}
      </div>
    </div>
  );
}
