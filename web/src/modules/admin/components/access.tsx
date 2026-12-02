import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  Loading03Icon,
  LockKeyholeIcon,
  UserAdd01Icon,
  UserBlock01Icon,
} from "@hugeicons/core-free-icons";
import { QueryContent } from "@/components/shared/query-content";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { grantPlatformAccess, revokePlatformAccess } from "../actions";
import { adminAccessRegistryOptions, adminRootKey, clearAdminQueryCache, isAdminDeniedError } from "../queries";
import { formatCairoDateTime, type AdminRole } from "../types";
import { AdminSection } from "./section";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

const ROLE_LABELS: Record<AdminRole, string> = {
  developer: "Developer",
  product_manager: "Product Manager",
};

export function AdminAccessView() {
  const access = useAdminAccess();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);

  const registryQuery = useQuery(adminAccessRegistryOptions(access.userId));

  if (registryQuery.error && isAdminDeniedError(registryQuery.error)) {
    clearAdminQueryCache(queryClient);
    return <AdminAccessDeniedView reason="Platform admin verification expired or was revoked." />;
  }

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: adminRootKey(access.userId) });
  }

  async function onRevoke(targetUserId: string) {
    setActionError(null);
    const res = await revokePlatformAccess({ targetUserId });
    if (!res.ok) {
      setActionError(res.message);
      return;
    }
    await refresh();
  }

  return (
    <div className="page-shell max-w-none py-[var(--page-padding-x)]">
      <h1 className="sr-only">Platform access</h1>
      {actionError && (
        <Alert variant="destructive">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <QueryContent
        query={registryQuery}
        label="platform access"
        isEmpty={() => false}
        emptyTitle="No access entries"
      >
        {(data) => (
          <div className="flex flex-col gap-6">
            <AdminSection
              title="Platform registry"
              bare
              action={access.canManageAccess ? <GrantAccessDialog onSaved={refresh} /> : <Badge variant="outline" className="text-xs font-normal">Read-only access</Badge>}
            >
              {data.admins.length === 0 ? (
                <Empty className="border-none py-12">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <HugeiconsIcon icon={LockKeyholeIcon} size={20} strokeWidth={1.5} aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>No platform admins registered</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Permissions</TableHead>
                      <TableHead>Status</TableHead>
                      {access.canManageAccess && <TableHead className="text-right">Action</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.admins.map((row) => (
                      <TableRow key={row.userId}>
                        <TableCell>
                          <span className="block font-medium">{row.displayName ?? "Edra User"}</span>
                          <span className="block font-mono text-xs text-muted-foreground">{row.userId}</span>
                        </TableCell>
                        <TableCell>{ROLE_LABELS[row.role]}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant="outline" className="text-[11px] font-normal">Read analytics</Badge>
                            {row.canEditCustomersBilling && (
                              <Badge variant="secondary" className="text-[11px] font-normal">Billing edit</Badge>
                            )}
                            {row.canManageAccess && (
                              <Badge variant="secondary" className="text-[11px] font-normal">Access manager</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {row.revokedAt ? (
                            <Badge variant="destructive" className="text-[11px] font-normal">
                              Revoked {formatCairoDateTime(row.revokedAt)}
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[11px] font-normal">Active</Badge>
                          )}
                        </TableCell>
                        {access.canManageAccess && (
                          <TableCell className="text-right">
                            {!row.revokedAt && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="gap-1.5 text-destructive hover:text-destructive"
                                onClick={() => void onRevoke(row.userId)}
                              >
                                <HugeiconsIcon icon={UserBlock01Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
                                Revoke
                              </Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </AdminSection>

            <Collapsible open={auditOpen} onOpenChange={setAuditOpen}>
            <AdminSection
              title="Access audit trail"
              bare
              action={
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={auditOpen ? "Hide audit trail" : "Show audit trail"}>
                    <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.5} className={`transition-transform duration-200 ${auditOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                  </Button>
                </CollapsibleTrigger>
              }
            >
              <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
              {data.events.length === 0 ? (
                <Empty className="border-none py-10">
                  <EmptyHeader>
                    <EmptyTitle>No access events recorded</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Changed fields</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.events.map((event) => (
                      <TableRow key={event.id}>
                        <TableCell className="text-xs tabular-nums whitespace-nowrap">
                          {formatCairoDateTime(event.occurredAt)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {event.actorName ?? event.actorId ?? "Bootstrap"}
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="block">{event.targetName ?? event.targetUserId}</span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px] font-normal">{event.action}</Badge>
                        </TableCell>
                        <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                          {JSON.stringify(event.changedFields)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              </CollapsibleContent>
            </AdminSection>
            </Collapsible>
          </div>
        )}
      </QueryContent>
    </div>
  );
}

function GrantAccessDialog({ onSaved }: { onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState("");
  const [role, setRole] = useState<AdminRole>("developer");
  const [canEditCustomersBilling, setCanEditCustomersBilling] = useState(false);
  const [canManageAccess, setCanManageAccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await grantPlatformAccess({
      targetUserId: targetUserId.trim(),
      role,
      canEditCustomersBilling,
      canManageAccess,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setTargetUserId("");
    setCanEditCustomersBilling(false);
    setCanManageAccess(false);
    setOpen(false);
    await onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" className="gap-1.5">
          <HugeiconsIcon icon={UserAdd01Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
          Grant or update access
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Grant or update platform admin</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-target-user">Supabase user ID</Label>
            <Input
              id="admin-target-user"
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-role">Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as AdminRole)}>
              <SelectTrigger id="admin-role"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="developer">Developer</SelectItem>
                <SelectItem value="product_manager">Product Manager</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="admin-edit-billing">Customer and billing edits</Label>
            <Switch
              id="admin-edit-billing"
              checked={canEditCustomersBilling}
              onCheckedChange={setCanEditCustomersBilling}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="admin-manage-access">Manage platform access</Label>
            <Switch
              id="admin-manage-access"
              checked={canManageAccess}
              onCheckedChange={setCanManageAccess}
            />
          </div>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving && <HugeiconsIcon icon={Loading03Icon} size={15} strokeWidth={1.5} className="mr-1.5 animate-spin" aria-hidden="true" />}
              Save grant
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
