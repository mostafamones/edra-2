import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon, Call02Icon, Megaphone01Icon, MailAdd01Icon, MoreHorizontalIcon, SecurityCheckIcon, UserBlock01Icon,
  UserCheck01Icon, UserGroupIcon, UserMinus01Icon,
} from "@hugeicons/core-free-icons";

import { cn } from "cn";

import type { AcademyEntry } from "@/modules/academies";
import { accountName } from "@/modules/account/contract";
import { FilterPopover } from "@/components/shared/filter-popover";
import { HeaderActions } from "@/components/shared/header-actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { ROLE_LABELS } from "../format";
import { fetchAllInvitations, fetchTeamMembers, staffQueryKeys } from "../queries";
import type { InvitationRow, TeamMember } from "../types";
import { canManageMember, roleChoices } from "../permissions";
import type { InvitationStatusFilter } from "../validation";
import { InvitationCard } from "./invitation-card";
import { InviteDialog } from "./invite-dialog";
import { RevokeDialog } from "./revoke-dialog";
import { MemberActionDialog, type MemberAction } from "./member-dialog";
import { StaffPreview } from "./preview";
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

const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3";

export function TeamMembers({ academy, userId, canManage }: {
  academy: AcademyEntry;
  userId: string;
  canManage: boolean;
}) {
  const academyId = academy.id;
  const [tab, setTab] = useState("members");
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

  // The first visit waits for both tabs' counts, so the page appears as one; a status filter change loads in place.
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
        <div role="status" aria-label="Loading team" className="space-y-5">
          {canManage && <div aria-hidden="true" className="flex h-9 items-center gap-6 border-b px-1"><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-24" /></div>}
          <CardsSkeleton count={6} />
        </div>
      ) : canManage ? (
        <Tabs value={tab} onValueChange={setTab} className="gap-5">
          <div className="flex items-center gap-3">
            <TabsList variant="line" className="min-w-0 flex-1 justify-start border-b">
              <TabsTrigger value="members" className="flex-none">Members<Count value={members.data?.length} /></TabsTrigger>
              <TabsTrigger value="invitations" className="flex-none">Invitations<Count value={invitations.data?.length} /></TabsTrigger>
            </TabsList>
            {tab === "invitations" && (
              <FilterPopover iconOnly fields={[{
                id: "status", label: "Status", value: status, defaultValue: DEFAULT_STATUS, options: STATUS_OPTIONS,
                onChange: (value: string) => setStatus(value as InvitationStatusFilter),
              }]} />
            )}
          </div>
          <TabsContent value="members">{membersPanel}</TabsContent>
          <TabsContent value="invitations">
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
          </TabsContent>
        </Tabs>
      ) : membersPanel}
      <RevokeDialog academyId={academyId} userId={userId} invitation={revoking} onClose={() => setRevoking(null)} />
      <MemberActionDialog academyId={academyId} userId={userId} action={memberAction} onClose={() => setMemberAction(null)} />
      <AnnouncementScopeDialog key={scoping?.userId ?? "none"} academyId={academyId} userId={userId} member={scoping} onClose={() => setScoping(null)} />
    </section>
  );
}

function Count({ value }: { value: number | undefined }) {
  return value === undefined ? null : <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">{value}</span>;
}

/** Loading, error and empty handling shared by both tabs; rows render as a card grid. */
function Panel<T>({ query, label, empty, children }: {
  query: { data?: T[]; isPending: boolean; isError: boolean; isFetching: boolean; refetch: () => unknown };
  label: string;
  empty: ReactNode;
  children: (rows: T[]) => ReactNode;
}) {
  if (query.isPending && !query.isError) {
    return (
      <div role="status" aria-label={`Loading ${label}`}><CardsSkeleton count={3} /></div>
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
      {query.data && (query.data.length ? <ul className={GRID}>{children(query.data)}</ul> : empty)}
    </div>
  );
}

/** Placeholders shaped like `MemberCard` and `InvitationCard`: avatar, name, role and phone. */
function CardsSkeleton({ count }: { count: number }) {
  return (
    <ul aria-hidden="true" className={GRID}>
      {Array.from({ length: count }, (_, key) => (
        <li key={key}>
          <Card size="sm" className="h-full items-center gap-0 rounded-xl px-4 pt-6 pb-5">
            <Skeleton className="size-20 rounded-full" />
            <Skeleton className="mt-5 h-4 w-28" />
            <Skeleton className="mt-2 h-3.5 w-16" />
            <Skeleton className="mt-6 h-3 w-24" />
          </Card>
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
  return (
    <Card size="sm" className="relative h-full items-center gap-0 rounded-xl px-4 pt-6 pb-5 text-center">
      {canManageMember(academy.role, member.role, userId, member.user_id) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="absolute top-3 right-3 text-muted-foreground" aria-label={`Actions for ${name}`}>
              <HugeiconsIcon strokeWidth={1.5} icon={MoreHorizontalIcon} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-fit">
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
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {suspended && <Badge variant="destructive" className="absolute top-3 left-3">Suspended</Badge>}
      <Avatar aria-hidden="true" className={cn("size-20", suspended && "opacity-50 grayscale")}>
        <AvatarImage src={member.avatarUrl} alt="" />
        <AvatarFallback className="text-xl">{initials}</AvatarFallback>
      </Avatar>
      <div className="mt-4 flex w-full min-w-0 flex-col items-center">
        <h3 dir="auto" className="w-full truncate text-base font-semibold text-foreground">
          <StaffPreview userId={suspended ? undefined : member.user_id} name={name} avatarUrl={member.avatarUrl} role={member.role} className="justify-center text-base font-semibold text-foreground" />
        </h3>
        <p className={cn("text-sm", member.role === "owner" ? "text-primary" : "text-muted-foreground")}>
          {ROLE_LABELS[member.role]}{member.user_id === userId && <span className="text-muted-foreground"> · You</span>}
        </p>
      </div>
      <div className="flex w-full items-center justify-center gap-1.5 pt-5 text-xs text-muted-foreground">
        <HugeiconsIcon strokeWidth={1.5} icon={Call02Icon} className="size-3.5 shrink-0" aria-hidden="true" />
        {member.profiles.phone ? <span dir="ltr" className="tabular-nums">{member.profiles.phone}</span> : "No phone"}
      </div>
    </Card>
  );
}
