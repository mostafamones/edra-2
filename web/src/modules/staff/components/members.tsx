import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon, Call02Icon, Copy01Icon, Megaphone01Icon, Message01Icon, MailAdd01Icon, MoreHorizontalIcon, SecurityCheckIcon, UserBlock01Icon,
  UserCheck01Icon, UserGroupIcon, UserMinus01Icon,
} from "@hugeicons/core-free-icons";

import { cn } from "cn";

import type { AcademyEntry } from "@/modules/academies";
import { accountName } from "@/modules/account/contract";
import { useDirectMessage } from "@/components/shared/direct-message";
import { FilterPopover } from "@/components/shared/filter-popover";
import { HeaderActions } from "@/components/shared/header-actions";
import { SectionHeader } from "@/components/shared/section-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { ROLE_LABELS, displayStaffPhone } from "../format";
import { fetchAllInvitations, fetchTeamMembers, staffQueryKeys } from "../queries";
import type { InvitationRow, TeamMember } from "../types";
import { canManageMember, roleChoices } from "../permissions";
import type { InvitationStatusFilter } from "../validation";
import { InvitationCard } from "./invitation-card";
import { InviteDialog } from "./invite-dialog";
import { RevokeDialog } from "./revoke-dialog";
import { MemberActionDialog, type MemberAction } from "./member-dialog";
import { StaffPreview } from "./preview";
import { ROW_ACTIONS } from "./row-actions";
import { AnnouncementScopeDialog } from "@/modules/announcements";
import { isAcademyManager } from "@/modules/academies/roles";

const DEFAULT_STATUS: InvitationStatusFilter = "pending";
const STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "accepted", label: "Accepted" },
  { value: "revoked", label: "Revoked" },
  { value: "expired", label: "Expired" },
  { value: "all", label: "All" },
];

/** One card per section, its rows split by dividers like a settings group. */
const LIST = "divide-y divide-border/60 overflow-hidden rounded-lg border bg-transparent";

export function TeamMembers({ academy, userId, canManage }: {
  academy: AcademyEntry;
  userId: string;
  canManage: boolean;
}) {
  const academyId = academy.id;
  const [status, setStatus] = useState<InvitationStatusFilter>(DEFAULT_STATUS);
  const [revoking, setRevoking] = useState<InvitationRow | null>(null);
  const [memberAction, setMemberAction] = useState<MemberAction | null>(null);
  const [scoping, setScoping] = useState<{ userId: string; name: string } | null>(null);
  const members = useQuery({
    queryKey: staffQueryKeys.members(userId, academyId),
    queryFn: ({ signal }) => fetchTeamMembers(academyId, signal),
    enabled: Boolean(userId),
  });
  const invitations = useQuery({
    queryKey: staffQueryKeys.invitationList(userId, academyId, status),
    queryFn: ({ signal }) => fetchAllInvitations(academyId, status, signal),
    enabled: Boolean(userId) && canManage,
  });

  // The first visit waits for both sections, so the page appears as one; a status filter change loads in place.
  const [settled, setSettled] = useState(false);
  const answered = (query: { data?: unknown; error: unknown }) => query.data !== undefined || Boolean(query.error);
  if (!settled && answered(members) && (!canManage || answered(invitations))) setSettled(true);

  const membersPanel = (
    <Panel
      query={members}
      label="team members"
      empty={<EmptyState icon={UserGroupIcon} title="No team members found" />}
    >
      {(rows) => rows.map((member) => (
        <li key={member.user_id} className="min-w-0">
          <MemberCard academy={academy} userId={userId} member={member} onAction={setMemberAction} onScope={setScoping} />
        </li>
      ))}
    </Panel>
  );

  return (
    <section aria-label="Team" className="space-y-5">
      {canManage && <HeaderActions><InviteDialog academy={academy} userId={userId} /></HeaderActions>}
      {!settled ? (
        <div role="status" aria-label="Loading team" className="flex flex-col gap-8">
          <div aria-hidden="true" className="flex flex-col gap-2">
            <div className="flex h-6 items-center"><Skeleton className="h-4 w-20" /></div>
            <CardsSkeleton count={4} rows="members" />
          </div>
          {canManage && (
            <div aria-hidden="true" className="flex flex-col gap-2">
              <div className="flex h-9 items-center justify-between"><Skeleton className="h-4 w-24" /><Skeleton className="size-8" /></div>
              <CardsSkeleton count={2} rows="invitations" />
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          <section className="flex flex-col gap-2">
            <SectionHeader as="h2" size="base" title={count("Members", members.data?.length)} />
            {membersPanel}
          </section>
          {canManage && (
          <section className="flex flex-col gap-2">
            <SectionHeader as="h2" size="base" title={count("Invitations", invitations.data?.length)} action={(
              <FilterPopover iconOnly fields={[{
                id: "status", label: "Status", value: status, defaultValue: DEFAULT_STATUS, options: STATUS_OPTIONS,
                onChange: (value: string) => setStatus(value as InvitationStatusFilter),
              }]} />
            )} />
            <Panel
              query={invitations}
              label="invitations"
                      empty={(
                <EmptyState icon={MailAdd01Icon} title={status === "all" ? "No invitations" : `No ${status} invitations`}>
                  {status !== DEFAULT_STATUS && <Button variant="outline" size="sm" onClick={() => setStatus(DEFAULT_STATUS)}>Clear filter</Button>}
                </EmptyState>
              )}
            >
              {(rows) => rows.map((row) => (
                <li key={row.id} className="min-w-0"><InvitationCard row={row} onRevoke={setRevoking} /></li>
              ))}
            </Panel>
          </section>
          )}
        </div>
      )}
      <RevokeDialog academyId={academyId} userId={userId} invitation={revoking} onClose={() => setRevoking(null)} />
      <MemberActionDialog academyId={academyId} userId={userId} action={memberAction} onClose={() => setMemberAction(null)} />
      <AnnouncementScopeDialog key={scoping?.userId ?? "none"} academyId={academyId} userId={userId} member={scoping} onClose={() => setScoping(null)} />
    </section>
  );
}

function count(title: string, value: number | undefined) {
  return <>{title}{value !== undefined && <span className="ml-1.5 text-sm font-normal text-muted-foreground tabular-nums">{value}</span>}</>;
}

/** Loading, error and empty handling shared by both sections; rows render one per line. */
function Panel<T>({ query, label, empty, children }: {
  query: { data?: T[]; isPending: boolean; isError: boolean; isFetching: boolean; refetch: () => unknown };
  label: string;
  empty: ReactNode;
  children: (rows: T[]) => ReactNode;
}) {
  if (query.isPending && !query.isError) {
    return (
      <div role="status" aria-label={`Loading ${label}`}><CardsSkeleton count={3} rows={label === "invitations" ? "invitations" : "members"} /></div>
    );
  }
  return (
    <div className="space-y-4">
      {query.isError && (
        <Alert variant="destructive">
          <HugeiconsIcon strokeWidth={1.5} icon={AlertCircleIcon} />
          <AlertTitle>Couldn’t load {label}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            Check your connection and try again.
            <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Retrying…" : "Retry"}</Button>
          </AlertDescription>
        </Alert>
      )}
      {query.data && (query.data.length ? <ul className={LIST}>{children(query.data)}</ul> : empty)}
    </div>
  );
}

/** Placeholders shaped like `MemberCard` and `InvitationCard`: avatar beside name and role badge, then phone. */
/** Mirrors the loaded rows: a member's name sits in its 24px preview button, an invitation's phone in plain 20px text. */
function CardsSkeleton({ count, rows }: { count: number; rows: "members" | "invitations" }) {
  return (
    <ul aria-hidden="true" className={LIST}>
      {Array.from({ length: count }, (_, key) => (
        <li key={key}>
          <div className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-11 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className={cn("flex items-center", rows === "members" ? "h-6" : "h-5")}><Skeleton className="h-3.5 w-36" /></div>
              <div className="flex h-5 items-center"><Skeleton className="h-3 w-48" /></div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function EmptyState({ icon, title, children }: { icon: typeof UserGroupIcon; title: string; children?: ReactNode }) {
  return (
    <Empty className="min-h-56 rounded-xl border border-dashed bg-card/20">
      <EmptyHeader>
        <EmptyMedia variant="icon"><HugeiconsIcon strokeWidth={1.5} icon={icon} aria-hidden="true" /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}

function MemberCard({ academy, userId, member, onAction, onScope }: {
  academy: AcademyEntry;
  userId: string;
  member: TeamMember;
  onAction: (action: MemberAction) => void;
  onScope: (member: { userId: string; name: string }) => void;
}) {
  const name = accountName(member.profiles) || "Team member";
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const suspended = Boolean(member.suspended_at);
  const choices = roleChoices(academy.role, member.role, userId, member.user_id);
  const directMessage = useDirectMessage();
  const self = member.user_id === userId;
  const phone = member.profiles.phone;
  const canMessage = Boolean(directMessage) && !self && !suspended;
  const manageable = canManageMember(academy.role, member.role, userId, member.user_id);

  async function copyPhone() {
    if (!phone) return;
    try { await navigator.clipboard.writeText(displayStaffPhone(phone)); toast.success("Phone number copied"); }
    catch { toast.error("Couldn’t copy the phone number."); }
  }

  return (
    <div className="group/row flex items-center gap-3 px-4 py-3">
      <Avatar aria-hidden="true" className={cn("size-11 shrink-0", suspended && "opacity-50 grayscale")}>
        <AvatarImage src={member.avatarUrl} alt="" />
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {/* The heading takes the whole width: the preview button's negative margin would otherwise clip a name that fits. */}
        <h3 dir="auto" className="flex min-w-0 text-sm font-semibold text-foreground">
          <StaffPreview userId={suspended ? undefined : member.user_id} name={name} avatarUrl={member.avatarUrl} role={member.role} className="text-sm font-semibold text-foreground" />
        </h3>
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="shrink-0 text-muted-foreground">{ROLE_LABELS[member.role]}</Badge>
          <span className="flex min-w-0 items-center gap-1">
            <HugeiconsIcon strokeWidth={1.5} icon={Call02Icon} className="size-3.5 shrink-0" aria-hidden="true" />
            {member.profiles.phone ? <span dir="ltr" className="truncate">{displayStaffPhone(member.profiles.phone)}</span> : <span>No phone</span>}
          </span>
        </div>
      </div>
      {self && <Badge variant="outline" className="shrink-0 text-muted-foreground">You</Badge>}
      {suspended && <Badge variant="destructive" className="shrink-0">Suspended</Badge>}
      <div className={ROW_ACTIONS}>
        {canMessage && (
          <RowAction label="Message" onClick={() => directMessage?.startDirect({ userId: member.user_id, name, avatarUrl: member.avatarUrl })}>
            <HugeiconsIcon strokeWidth={1.5} icon={Message01Icon} />
          </RowAction>
        )}
        {phone && !self && (
          <RowAction label="Call" href={`tel:+${phone.replace(/^\+/, "")}`}>
            <HugeiconsIcon strokeWidth={1.5} icon={Call02Icon} />
          </RowAction>
        )}
        {/* Your own row has no actions. */}
        {!self && (phone || manageable) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label={`More actions for ${name}`}>
              <HugeiconsIcon strokeWidth={1.5} icon={MoreHorizontalIcon} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-fit">
            {phone && <DropdownMenuItem onSelect={() => void copyPhone()}><HugeiconsIcon strokeWidth={1.5} icon={Copy01Icon} />Copy phone number</DropdownMenuItem>}
            {phone && manageable && <DropdownMenuSeparator />}
            {manageable && <>
            {choices.length > 0 && <>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger><HugeiconsIcon strokeWidth={1.5} icon={SecurityCheckIcon} />Change role</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {choices.map((role) => <DropdownMenuItem key={role} onSelect={() => onAction({ member, kind: "role", role })}>{ROLE_LABELS[role]}</DropdownMenuItem>)}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
            </>}
            {member.role === "instructor" && isAcademyManager(academy.role) && <>
              <DropdownMenuItem onSelect={() => onScope({ userId: member.user_id, name })}><HugeiconsIcon strokeWidth={1.5} icon={Megaphone01Icon} />Announcement audience</DropdownMenuItem>
              <DropdownMenuSeparator />
            </>}
            {suspended
              ? <DropdownMenuItem onSelect={() => onAction({ member, kind: "restore" })}><HugeiconsIcon strokeWidth={1.5} icon={UserCheck01Icon} />Restore access</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => onAction({ member, kind: "suspend" })}><HugeiconsIcon strokeWidth={1.5} icon={UserBlock01Icon} />Suspend access</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" onSelect={() => onAction({ member, kind: "remove" })}><HugeiconsIcon strokeWidth={1.5} icon={UserMinus01Icon} />Remove</DropdownMenuItem>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>
        )}
      </div>
    </div>
  );
}

/** An icon-only row action with a tooltip; a link when it has `href`. */
function RowAction({ label, href, onClick, children }: { label: string; href?: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={label} onClick={onClick} asChild={Boolean(href)}>
          {href ? <a href={href}>{children}</a> : children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
