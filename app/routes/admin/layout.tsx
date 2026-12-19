// Owner: admin agent. Platform admin shell. Non-admins get a 404 from requireAdmin.
import { Link, Outlet, isRouteErrorResponse, useRouteError } from "react-router";
import { env } from "cloudflare:workers";
import { ArrowLeft } from "lucide-react";
import type { Route } from "./+types/layout";
import { requireAdmin } from "../../../server/admin/guard";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { TooltipProvider } from "~/components/ui/tooltip";

export const meta: Route.MetaFunction = () => [{ title: "Admin · AutoBlog" }, { name: "robots", content: "noindex, nofollow" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAdmin(request, env);
  return { email: auth.user.email };
}

function Shell({ email, children }: { email?: string; children: React.ReactNode }) {
  return (
    <TooltipProvider>
      <div className="min-h-svh bg-background text-foreground">
        <header className="sticky top-0 z-40 h-14 border-b bg-background">
          <div className="mx-auto flex h-full max-w-[1400px] items-center justify-between gap-4 px-6 lg:px-8">
            <Link to="/admin" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <span className="size-3 rounded-sm bg-primary" aria-hidden="true" />
              AutoBlog admin
            </Link>
            <nav aria-label="Admin" className="flex min-w-0 items-center gap-3">
              {email ? (
                <span className="hidden min-w-0 truncate text-sm text-muted-foreground sm:inline" title={email}>
                  {email}
                </span>
              ) : null}
              <Button variant="ghost" size="sm" asChild>
                <Link to="/dashboard">
                  <ArrowLeft className="size-4 text-muted-foreground" strokeWidth={1.5} data-icon="inline-start" />
                  Dashboard
                </Link>
              </Button>
            </nav>
          </div>
        </header>
        <main className="mx-auto grid max-w-[1400px] gap-8 px-6 py-8 lg:px-8">{children}</main>
      </div>
    </TooltipProvider>
  );
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  return (
    <Shell email={loaderData.email}>
      <Outlet />
    </Shell>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  // Non-admins see the same thing as any unknown URL.
  if (status === 404) {
    return (
      <main className="grid min-h-svh place-content-center gap-2 bg-background px-4 text-center text-foreground">
        <h1 className="text-4xl font-semibold tabular-nums">404</h1>
        <p className="text-sm text-muted-foreground">The requested page could not be found.</p>
        <div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/">Go home</Link>
          </Button>
        </div>
      </main>
    );
  }
  return (
    <Shell>
      <Alert variant="destructive" role="alert">
        <AlertTitle>Something went wrong loading this page ({status})</AlertTitle>
        {error instanceof Error ? <AlertDescription>{error.message}</AlertDescription> : null}
      </Alert>
    </Shell>
  );
}
