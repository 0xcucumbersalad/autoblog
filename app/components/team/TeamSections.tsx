// Owner: team-account agent. Sections for /dashboard/team. All mutations post to the route action.
import { useEffect, useState, type ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { Link2, MoreHorizontal, RefreshCw, Trash2, LogOut } from "lucide-react";
import type { TeamOverview, TeamMember, PendingInvite } from "../../../server/team/service";
import { Section, StatusText } from "~/components/app/primitives";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Progress } from "~/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "~/components/ui/tooltip";
import { ConfirmDialog, CopyLink, ErrorText, Spinner, errorOf, formatDate, type FetcherResult } from "./ui";

const ACTION = "/dashboard/team";
const ICON = "size-4 text-muted-foreground";

function useTeamFetcher(key?: string) {
  return useFetcher<FetcherResult>(key ? { key } : undefined);
}

function roleLabel(role: string) {
  return role === "owner" ? "Owner" : "Member";
}

function TableFrame({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-lg border border-border bg-card">{children}</div>;
}

// ---------------------------------------------------------------------------

export function OrgCard({ data }: { data: TeamOverview }) {
  const f = useTeamFetcher("team-rename");
  const isOwner = data.me.role === "owner";
  const [name, setName] = useState(data.org.name);
  const pct = Math.min(100, Math.round((data.seats.used / Math.max(1, data.seats.limit)) * 100));
  const full = data.seats.used >= data.seats.limit;
  const busy = f.state !== "idle";
  const dirty = name.trim() !== data.org.name;

  useEffect(() => setName(data.org.name), [data.org.name]);

  return (
    <Section title="Workspace">
      <Card>
        <CardContent className="grid gap-6 md:grid-cols-[minmax(0,1fr)_240px]">
          {isOwner ? (
            <f.Form method="post" action={ACTION} className="grid gap-2">
              <input type="hidden" name="intent" value="rename" />
              <Field>
                <FieldLabel htmlFor="workspace-name">Workspace name</FieldLabel>
                <div className="flex gap-2">
                  <Input id="workspace-name" name="name" className="max-w-sm" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={80} required />
                  <Button type="submit" variant="outline" disabled={busy || !dirty}>
                    {busy ? <Spinner /> : null}
                    Save
                  </Button>
                </div>
                <FieldDescription>
                  {data.org.planName} plan · you're an owner
                </FieldDescription>
              </Field>
              {errorOf(f) ? <ErrorText>{errorOf(f)}</ErrorText> : null}
            </f.Form>
          ) : (
            <div className="grid gap-1">
              <span className="text-sm text-muted-foreground">Workspace name</span>
              <span className="text-base font-medium text-foreground">{data.org.name}</span>
              <span className="text-sm text-muted-foreground">{data.org.planName} plan · you're a member</span>
            </div>
          )}
          <div className="grid content-start gap-2">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-muted-foreground">Seats used</span>
              <span className={full ? "font-medium text-foreground tabular-nums" : "text-foreground tabular-nums"}>
                {data.seats.used} of {data.seats.limit}
              </span>
            </div>
            <Progress value={pct} aria-label="Seats used" />
            <span className="text-sm text-muted-foreground">Pending invites count toward seats</span>
            {full && isOwner ? (
              <Button asChild variant="outline" size="sm" className="mt-1 self-start">
                <Link to="/dashboard/billing">Upgrade for more seats</Link>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function RoleSelect({ m, data }: { m: TeamMember; data: TeamOverview }) {
  const role = useTeamFetcher();
  const ownerCount = data.members.filter((x) => x.role === "owner").length;
  const lastOwner = m.role === "owner" && ownerCount <= 1;
  const pendingRole = role.state !== "idle" ? (role.formData?.get("role") as string | null) : null;
  const err = errorOf(role);

  const select = (
    <Select
      value={pendingRole ?? m.role}
      disabled={role.state !== "idle" || lastOwner}
      onValueChange={(value) => role.submit({ intent: "role", userId: m.userId, role: value }, { method: "post", action: ACTION })}
    >
      <SelectTrigger size="sm" className="w-28" aria-label={`Role for ${m.name || m.email}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="owner">Owner</SelectItem>
        <SelectItem value="member">Member</SelectItem>
      </SelectContent>
    </Select>
  );

  return (
    <div className="grid gap-1">
      {lastOwner ? (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="w-fit">
                {select}
              </span>
            </TooltipTrigger>
            <TooltipContent>Every workspace needs at least one owner</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        select
      )}
      {err ? <ErrorText>{err}</ErrorText> : null}
    </div>
  );
}

function MemberRow({ m, data }: { m: TeamMember; data: TeamOverview }) {
  const remove = useTeamFetcher();
  const [confirming, setConfirming] = useState(false);
  const isOwner = data.me.role === "owner";
  const isMe = m.userId === data.me.userId;
  const ownerCount = data.members.filter((x) => x.role === "owner").length;
  const lastOwner = m.role === "owner" && ownerCount <= 1;
  const canRemove = (isOwner || isMe) && !lastOwner;
  const busy = remove.state !== "idle";
  const err = errorOf(remove);
  const who = m.name || m.email;

  return (
    <>
      <TableRow>
        <TableCell>
          <div className="grid min-w-0">
            <span className="truncate font-medium text-foreground">
              {who}
              {isMe ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
            </span>
            {m.name ? <span className="truncate text-sm text-muted-foreground">{m.email}</span> : null}
          </div>
        </TableCell>
        <TableCell>{isOwner ? <RoleSelect m={m} data={data} /> : <span className="text-sm text-foreground">{roleLabel(m.role)}</span>}</TableCell>
        <TableCell className="text-muted-foreground">{formatDate(m.joinedAt)}</TableCell>
        <TableCell className="text-right">
          {canRemove ? (
            <>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Actions for ${who}`}>
                    {busy ? <Spinner className="text-muted-foreground" /> : <MoreHorizontal strokeWidth={1.5} className={ICON} />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                    {isMe ? <LogOut strokeWidth={1.5} /> : <Trash2 strokeWidth={1.5} />}
                    {isMe ? "Leave workspace" : "Remove from workspace"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={isMe ? "Leave this workspace?" : `Remove ${who}?`}
                description={isMe ? "You'll lose access to its sites and posts until someone invites you again." : "They'll lose access to this workspace's sites and posts right away."}
                confirmLabel={isMe ? "Leave" : "Remove"}
                onConfirm={() => remove.submit({ intent: "remove", userId: m.userId }, { method: "post", action: ACTION })}
              />
            </>
          ) : null}
        </TableCell>
      </TableRow>
      {err ? (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={4} className="pt-0">
            <ErrorText>{err}</ErrorText>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

export function MembersCard({ data }: { data: TeamOverview }) {
  return (
    <Section
      title="Members"
      actions={
        <span className="text-sm text-muted-foreground">
          {data.members.length} {data.members.length === 1 ? "person" : "people"}
        </span>
      }
    >
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="w-36">Role</TableHead>
              <TableHead className="w-36">Joined</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.members.map((m) => (
              <MemberRow key={m.userId} m={m} data={data} />
            ))}
          </TableBody>
        </Table>
      </TableFrame>
      {data.members.length === 1 && data.me.role === "owner" ? <p className="text-sm text-muted-foreground">It's just you for now. Invite a teammate below.</p> : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------

export function InviteCard({ data }: { data: TeamOverview }) {
  const f = useTeamFetcher("team-invite");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const full = data.seats.used >= data.seats.limit;
  const busy = f.state !== "idle";
  const done = f.state === "idle" && f.data?.ok && f.data.intent === "invite" ? f.data : null;

  useEffect(() => {
    if (done) {
      setEmail("");
      setRole("member");
    }
  }, [done]);

  return (
    <Section title="Invite someone" description="We'll email them a link that works for 7 days. You can also copy it and send it yourself.">
      {full ? (
        <Alert>
          <AlertDescription>
            <p>
              {data.seats.limit === 1 ? "Your plan includes 1 seat." : `All ${data.seats.limit} seats are in use.`}{" "}
              <Link to="/dashboard/billing" className="font-medium text-foreground underline underline-offset-4">
                Upgrade your plan
              </Link>{" "}
              to invite more people{data.invites.length ? ", or revoke a pending invite" : ""}.
            </p>
          </AlertDescription>
        </Alert>
      ) : (
        <f.Form method="post" action={ACTION} className="grid gap-2">
          <input type="hidden" name="intent" value="invite" />
          <div className="flex flex-col gap-2 sm:flex-row">
            <FieldLabel htmlFor="invite-email" className="sr-only">
              Email
            </FieldLabel>
            <Input
              id="invite-email"
              type="email"
              name="email"
              required
              autoComplete="off"
              placeholder="teammate@company.com"
              className="sm:max-w-sm sm:flex-1"
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
            />
            <Select name="role" value={role} onValueChange={setRole}>
              <SelectTrigger className="w-full sm:w-32" aria-label="Role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="owner">Owner</SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner /> : null}
              Send invite
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">Owners can manage members and the workspace name. Members work on sites and posts.</p>
          {errorOf(f) ? <ErrorText>{errorOf(f)}</ErrorText> : null}
        </f.Form>
      )}
      {done?.link ? (
        <div className="grid gap-2">
          <span className="text-sm text-foreground">Invite created. If the email doesn't arrive, send this link:</span>
          <CopyLink value={done.link} />
        </div>
      ) : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------

function InviteRow({ inv, isOwner }: { inv: PendingInvite; isOwner: boolean }) {
  const resend = useTeamFetcher();
  const revoke = useTeamFetcher();
  const [confirming, setConfirming] = useState(false);
  const link = resend.state === "idle" && resend.data?.ok ? resend.data.link : undefined;
  const err = errorOf(resend) ?? errorOf(revoke);
  const busy = resend.state !== "idle" || revoke.state !== "idle";
  const cols = isOwner ? 5 : 4;

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // The link stays visible below the row to copy by hand.
    }
  }

  return (
    <>
      <TableRow>
        <TableCell className="font-medium text-foreground">{inv.email}</TableCell>
        <TableCell className="text-foreground">{roleLabel(inv.role)}</TableCell>
        <TableCell className="text-muted-foreground">{formatDate(inv.createdAt)}</TableCell>
        <TableCell>{inv.expired ? <StatusText tone="error">Expired</StatusText> : <StatusText>Expires {formatDate(inv.expiresAt)}</StatusText>}</TableCell>
        {isOwner ? (
          <TableCell className="text-right">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Actions for invite to ${inv.email}`}>
                  {busy ? <Spinner className="text-muted-foreground" /> : <MoreHorizontal strokeWidth={1.5} className={ICON} />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => resend.submit({ intent: "resend", id: inv.id }, { method: "post", action: ACTION })}>
                  <RefreshCw strokeWidth={1.5} />
                  {inv.expired ? "Renew and resend" : "Resend with a new link"}
                </DropdownMenuItem>
                {link ? (
                  <DropdownMenuItem onSelect={copyLink}>
                    <Link2 strokeWidth={1.5} />
                    Copy new link
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                  <Trash2 strokeWidth={1.5} />
                  Revoke invite
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog
              open={confirming}
              onOpenChange={setConfirming}
              title="Revoke this invite?"
              description={`The link sent to ${inv.email} will stop working.`}
              confirmLabel="Revoke"
              onConfirm={() => revoke.submit({ intent: "revoke", id: inv.id }, { method: "post", action: ACTION })}
            />
          </TableCell>
        ) : null}
      </TableRow>
      {link || err ? (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={cols} className="pt-0">
            <div className="grid max-w-xl gap-2">
              {link ? <CopyLink value={link} label="New invite link" /> : null}
              {err ? <ErrorText>{err}</ErrorText> : null}
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

export function InvitesCard({ data }: { data: TeamOverview }) {
  const isOwner = data.me.role === "owner";
  return (
    <Section title="Pending invites" description={isOwner ? "Links are shown once for security. Resend to get a fresh one to copy." : undefined}>
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead className="w-36">Role</TableHead>
              <TableHead className="w-36">Sent</TableHead>
              <TableHead className="w-44">Status</TableHead>
              {isOwner ? (
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.invites.map((inv) => (
              <InviteRow key={inv.id} inv={inv} isOwner={isOwner} />
            ))}
          </TableBody>
        </Table>
      </TableFrame>
    </Section>
  );
}
