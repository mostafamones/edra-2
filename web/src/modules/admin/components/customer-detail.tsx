import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowLeft02Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  Edit01Icon,
  HistoryIcon,
  Loading03Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { QueryContent } from "@/components/shared/query-content";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  addCustomerNote,
  completeCustomerFollowUp,
  confirmBillingQuantity,
  recordBillingTerm,
  recordBillingCharge,
  updateCustomerDetails,
} from "../actions";
import { adminCustomerDetailOptions, adminRootKey, clearAdminQueryCache, isAdminDeniedError } from "../queries";
import {
  CURRENCY_OPTIONS,
  CUSTOMER_STATUS_LABELS,
  PLAN_KIND_LABELS,
  formatCairoDate,
  formatCairoDateTime,
  formatMoneyMinor,
  formatPlanRate,
  type AdminCustomerDetail,
  type BillingEstimate,
  type BillingChargeKind,
  type CustomerStatus,
  type PlanKind,
} from "../types";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

function minorFactor(currency: string): number {
  try {
    const digits = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
    return Math.pow(10, digits);
  } catch {
    return 100;
  }
}

function majorStringToMinor(raw: string, currency: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  const minor = Math.round(num * minorFactor(currency));
  if (!Number.isSafeInteger(minor) || minor > 2_000_000_000) return null;
  return minor;
}

function EstimateCard({ title, estimate }: { title: string; estimate: BillingEstimate }) {
  const term = estimate.term;
  return (
    <Card className="flex flex-col gap-2 rounded-xl p-5 shadow-none">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{title}</span>
        <Badge variant="outline" className="text-xs font-normal tabular-nums">
          {formatCairoDate(estimate.asOfDate)}
        </Badge>
      </div>

      {estimate.status === "available" && estimate.currency && estimate.monthlyMinor !== null ? (
        <>
          <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
            {formatMoneyMinor(estimate.monthlyMinor, estimate.currency)}
          </span>
          {estimate.term && (
            <div className="space-y-0.5 text-xs text-muted-foreground tabular-nums">
              <span className="block">
                {PLAN_KIND_LABELS[estimate.term.planKind]} ({formatPlanRate(estimate.term)}) · since {formatCairoDate(estimate.term.effectiveDate)}
              </span>
              {estimate.quantity && (
                <span className="block">
                  Confirmed quantity: {estimate.quantity.quantity.toLocaleString()} · since {formatCairoDate(estimate.quantity.effectiveDate)}
                  {estimate.quantity.operatorName && ` · ${estimate.quantity.operatorName}`}
                </span>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-1">
          <span className="block font-heading text-2xl font-semibold text-amber-700 dark:text-amber-400">
            Unavailable
          </span>
          <span className="block text-xs text-muted-foreground">
            {estimate.reason === "missing_confirmed_quantity"
              ? `Per-student plan active since ${estimate.term ? formatCairoDate(estimate.term.effectiveDate) : "—"} — confirm billing quantity to estimate`
              : "No commercial plan active on this date"}
          </span>
          {term?.planKind === "combined_monthly" && (
            <span className="block text-xs">
              Flat monthly fee: {formatMoneyMinor(term.amountMinor, term.currency)}
            </span>
          )}
        </div>
      )}
      {term?.monthlyFees?.map((fee, index) => (
        <div key={index} className="flex justify-between gap-2 text-xs">
          <span className="min-w-0 break-words">{fee.label}</span>
          <span className="shrink-0 tabular-nums">{formatMoneyMinor(fee.amountMinor, term.currency)}/month</span>
        </div>
      ))}
    </Card>
  );
}

export function AdminCustomerDetailView({ academyId }: { academyId: string }) {
  const access = useAdminAccess();
  const queryClient = useQueryClient();
  const [asOfDate, setAsOfDate] = useState<string>("");

  const detailQuery = useQuery(adminCustomerDetailOptions(access.userId, academyId, asOfDate || null));

  if (detailQuery.error && isAdminDeniedError(detailQuery.error)) {
    clearAdminQueryCache(queryClient);
    return <AdminAccessDeniedView reason="Platform admin verification expired or was revoked." />;
  }

  const canEdit = access.canEditCustomersBilling;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: adminRootKey(access.userId) });
  }

  return (
    <div className="page-shell max-w-none space-y-5 py-[var(--page-padding-x)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="gap-1.5">
            <Link href="/customers">
              <HugeiconsIcon icon={ArrowLeft02Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
              Customers
            </Link>
          </Button>
        </div>
        {!canEdit && (
          <Badge variant="outline" className="text-xs font-normal">Read-only access</Badge>
        )}
      </div>

      <QueryContent
        query={detailQuery}
        label="customer record"
        isEmpty={() => false}
        emptyTitle="Customer not found"
      >
        {(data) => (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-heading text-2xl font-semibold tracking-tight">{data.academy.name}</h1>
                  <Badge variant="secondary">{CUSTOMER_STATUS_LABELS[data.customer.status]}</Badge>
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">
                  /{data.academy.slug}
                  {data.academy.subject ? ` · ${data.academy.subject}` : ""}
                  {" · "}Created {formatCairoDate(data.academy.createdAt)}
                </p>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <EditCustomerDialog data={data} onSaved={refresh} />
                  <RecordPlanDialog data={data} onSaved={refresh} />
                  <ConfirmQuantityDialog data={data} onSaved={refresh} />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <EstimateCard title="Current estimated monthly billing" estimate={data.currentEstimate} />
              <Card className="flex flex-col gap-3 rounded-xl p-5 shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="billing-as-of" className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground">
                    <HugeiconsIcon icon={Calendar03Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Historical estimate as of Cairo date</span>
                  </Label>
                  <Input
                    id="billing-as-of"
                    type="date"
                    value={asOfDate || data.todayCairo}
                    max="2100-12-31"
                    onChange={(e) => setAsOfDate(e.target.value)}
                    className="h-8 w-40 tabular-nums"
                  />
                </div>
                {data.historicalEstimate.status === "available"
                  && data.historicalEstimate.currency
                  && data.historicalEstimate.monthlyMinor !== null ? (
                  <div className="space-y-1">
                    <span className="block font-heading text-2xl font-semibold tabular-nums">
                      {formatMoneyMinor(data.historicalEstimate.monthlyMinor, data.historicalEstimate.currency)}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {data.historicalEstimate.term && `${PLAN_KIND_LABELS[data.historicalEstimate.term.planKind]} (${formatPlanRate(data.historicalEstimate.term)})`}
                      {data.historicalEstimate.quantity && ` × ${data.historicalEstimate.quantity.quantity.toLocaleString()} qty`}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <span className="block font-heading text-2xl font-semibold text-muted-foreground">Unavailable</span>
                    <span className="block text-xs text-muted-foreground">
                      {data.historicalEstimate.reason === "missing_confirmed_quantity"
                        ? "No confirmed billing quantity on or before that date"
                        : "No plan version effective on or before that date"}
                    </span>
                  </div>
                )}
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Card className="space-y-3 rounded-xl p-5 shadow-none">
                <h2 className="font-heading text-sm font-semibold">Business contact</h2>
                <dl className="grid grid-cols-2 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Contact</dt>
                  <dd className="text-right font-medium">{data.customer.businessContactName || "—"}</dd>
                  <dt className="text-muted-foreground">Phone</dt>
                  <dd className="text-right tabular-nums">{data.customer.businessContactPhone || "—"}</dd>
                  <dt className="text-muted-foreground">Email</dt>
                  <dd className="truncate text-right">{data.customer.businessContactEmail || "—"}</dd>
                  <dt className="text-muted-foreground">Follow-up</dt>
                  <dd className="text-right tabular-nums">
                    {data.customer.followUpAt ? formatCairoDateTime(data.customer.followUpAt) : "—"}
                  </dd>
                </dl>
                {data.customer.followUpNote && (
                  <div className="border-t pt-2 text-xs text-muted-foreground">
                    {data.customer.followUpNote}
                  </div>
                )}
              </Card>

              <Card className="space-y-3 rounded-xl p-5 shadow-none lg:col-span-2">
                <h2 className="font-heading text-sm font-semibold">Academy usage summary</h2>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 tabular-nums">
                  <div>
                    <span className="block text-xs text-muted-foreground">Student records</span>
                    <span className="text-xl font-semibold">{data.usage.activeStudents.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Linked students</span>
                    <span className="text-xl font-semibold">{data.usage.linkedStudents.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Active staff</span>
                    <span className="text-xl font-semibold">{data.usage.staffCount.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Open academic year</span>
                    <span className="text-xl font-semibold">{data.usage.openAcademicYearStart ?? "—"}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Sessions · 30d</span>
                    <span className="text-xl font-semibold">{data.usage.sessions30d.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Assessments</span>
                    <span className="text-xl font-semibold">{data.usage.assessmentsTotal.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Hours watched · 30d</span>
                    <span className="text-xl font-semibold">{data.usage.hoursWatched30d.toFixed(1)}h</span>
                  </div>
                </div>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card className="overflow-hidden rounded-xl p-0 shadow-none">
                <div className="border-b px-5 py-4">
                  <h2 className="text-sm font-semibold">Commercial plan versions</h2>
                </div>
                {data.terms.length === 0 ? (
                  <Empty className="border-none py-10">
                    <EmptyHeader>
                      <EmptyTitle>No plan versions recorded</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Effective</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead className="text-right">Rate</TableHead>
                        <TableHead>By</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.terms.map((term) => (
                        <TableRow key={term.id}>
                          <TableCell className="tabular-nums">{formatCairoDate(term.effectiveDate)}</TableCell>
                          <TableCell>{PLAN_KIND_LABELS[term.planKind]}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatPlanRate(term)}
                            {term.monthlyFees?.map((fee, index) => (
                              <span key={index} className="block text-xs text-muted-foreground">
                                {fee.label}: {formatMoneyMinor(fee.amountMinor, term.currency)}/month
                              </span>
                            ))}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{term.createdByName ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>

              <Card className="overflow-hidden rounded-xl p-0 shadow-none">
                <div className="border-b px-5 py-4">
                  <h2 className="text-sm font-semibold">Confirmed billing quantities</h2>
                </div>
                {data.quantities.length === 0 ? (
                  <Empty className="border-none py-10">
                    <EmptyHeader>
                      <EmptyTitle>No confirmed quantities recorded</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Effective</TableHead>
                        <TableHead className="text-right">Quantity</TableHead>
                        <TableHead>Operator</TableHead>
                        <TableHead>Recorded</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.quantities.map((qty) => (
                        <TableRow key={qty.id}>
                          <TableCell className="tabular-nums">{formatCairoDate(qty.effectiveDate)}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{qty.quantity.toLocaleString()}</TableCell>
                          <TableCell className="text-sm">{qty.operatorName ?? "—"}</TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular-nums">
                            {formatCairoDateTime(qty.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>
            </div>

            <ChargesSection data={data} canEdit={canEdit} onSaved={refresh} />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <NotesSection data={data} canEdit={canEdit} onSaved={refresh} />

              <Card className="overflow-hidden rounded-xl p-0 shadow-none">
                <div className="flex items-center gap-2 border-b px-5 py-4">
                  <HugeiconsIcon icon={HistoryIcon} size={16} strokeWidth={1.5} aria-hidden="true" />
                  <h2 className="text-sm font-semibold">Commercial change history</h2>
                </div>
                {data.history.length === 0 ? (
                  <Empty className="border-none py-10">
                    <EmptyHeader>
                      <EmptyTitle>No commercial changes recorded</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>When</TableHead>
                        <TableHead>Actor</TableHead>
                        <TableHead>Action</TableHead>
                        <TableHead>Changed fields</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.history.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="text-xs tabular-nums whitespace-nowrap">
                            {formatCairoDateTime(item.occurredAt)}
                          </TableCell>
                          <TableCell className="text-xs">{item.actorName ?? item.actorId ?? "System"}</TableCell>
                          <TableCell className="font-mono text-xs">{item.action}</TableCell>
                          <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                            {JSON.stringify(item.changedFields)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>
            </div>
          </div>
        )}
      </QueryContent>
    </div>
  );
}

function NotesSection({
  data,
  canEdit,
  onSaved,
}: {
  data: AdminCustomerDetail;
  canEdit: boolean;
  onSaved: () => Promise<void>;
}) {
  const [kind, setKind] = useState<"note" | "follow_up">("note");
  const [body, setBody] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitNote(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    setError(null);
    const res = await addCustomerNote({
      academyId: data.academy.id,
      kind,
      body: body.trim(),
      dueAt: kind === "follow_up" && dueAt ? new Date(dueAt).toISOString() : null,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setBody("");
    setDueAt("");
    await onSaved();
  }

  async function markComplete(noteId: string) {
    setError(null);
    const res = await completeCustomerFollowUp({ academyId: data.academy.id, noteId });
    if (!res.ok) {
      setError(res.message);
      return;
    }
    await onSaved();
  }

  return (
    <Card className="space-y-4 rounded-xl p-5 shadow-none">
      <h2 className="text-sm font-semibold">Internal notes &amp; follow-ups</h2>

      {canEdit && (
        <form onSubmit={submitNote} className="space-y-3 border-b pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={kind} onValueChange={(v) => setKind(v as "note" | "follow_up")}>
              <SelectTrigger aria-label="Note type" className="h-8 w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="note">Note</SelectItem>
                <SelectItem value="follow_up">Follow-up</SelectItem>
              </SelectContent>
            </Select>
            {kind === "follow_up" && (
              <Input
                type="datetime-local"
                aria-label="Follow-up due date"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="h-8 w-52"
              />
            )}
          </div>
          <Textarea
            aria-label="Note text"
            placeholder="Record customer note or follow-up"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
          />
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" size="sm" disabled={saving || !body.trim()}>
            {saving && <HugeiconsIcon icon={Loading03Icon} size={15} strokeWidth={1.5} className="mr-1.5 animate-spin" aria-hidden="true" />}
            Save {kind === "follow_up" ? "follow-up" : "note"}
          </Button>
        </form>
      )}

      {data.notes.length === 0 ? (
        <Empty className="border-none py-6">
          <EmptyHeader>
            <EmptyTitle>No notes yet</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y">
          {data.notes.map((note) => (
            <li key={note.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <Badge variant={note.kind === "follow_up" ? "secondary" : "outline"} className="text-[11px] font-normal">
                    {note.kind === "follow_up" ? "Follow-up" : "Note"}
                  </Badge>
                  {note.dueAt && (
                    <span className="text-muted-foreground tabular-nums">
                      Due {formatCairoDateTime(note.dueAt)}
                    </span>
                  )}
                  {note.completedAt && (
                    <Badge variant="outline" className="gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                      <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={1.5} aria-hidden="true" />
                      Completed
                    </Badge>
                  )}
                </div>
                <span className="text-muted-foreground tabular-nums">
                  {note.createdByName ?? "Admin"} · {formatCairoDateTime(note.createdAt)}
                </span>
              </div>
              <p className="text-sm">{note.body}</p>
              {canEdit && note.kind === "follow_up" && !note.completedAt && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  onClick={() => void markComplete(note.id)}
                >
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} strokeWidth={1.5} aria-hidden="true" />
                  Mark complete
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function EditCustomerDialog({ data, onSaved }: { data: AdminCustomerDetail; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CustomerStatus>(data.customer.status);
  const [contactName, setContactName] = useState(data.customer.businessContactName ?? "");
  const [contactPhone, setContactPhone] = useState(data.customer.businessContactPhone ?? "");
  const [contactEmail, setContactEmail] = useState(data.customer.businessContactEmail ?? "");
  const [followUpAt, setFollowUpAt] = useState("");
  const [followUpNote, setFollowUpNote] = useState(data.customer.followUpNote ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await updateCustomerDetails({
      academyId: data.academy.id,
      status,
      contactName: contactName.trim() || null,
      contactPhone: contactPhone.trim() || null,
      contactEmail: contactEmail.trim() || null,
      followUpAt: followUpAt ? new Date(followUpAt).toISOString() : null,
      followUpNote: followUpNote.trim() || null,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setOpen(false);
    await onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <HugeiconsIcon icon={Edit01Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
          Edit customer
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit customer record</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="cust-status">Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as CustomerStatus)}>
              <SelectTrigger id="cust-status"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(CUSTOMER_STATUS_LABELS).map(([k, label]) => (
                  <SelectItem key={k} value={k}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cust-contact-name">Business contact</Label>
              <Input id="cust-contact-name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-contact-phone">Phone</Label>
              <Input id="cust-contact-phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cust-contact-email">Email</Label>
            <Input id="cust-contact-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cust-followup-at">Follow-up date</Label>
              <Input id="cust-followup-at" type="datetime-local" value={followUpAt} onChange={(e) => setFollowUpAt(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-followup-note">Follow-up summary</Label>
              <Input id="cust-followup-note" value={followUpNote} onChange={(e) => setFollowUpNote(e.target.value)} />
            </div>
          </div>
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Save failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving && <HugeiconsIcon icon={Loading03Icon} size={15} strokeWidth={1.5} className="mr-1.5 animate-spin" aria-hidden="true" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RecordPlanDialog({ data, onSaved }: { data: AdminCustomerDetail; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const term = data.currentEstimate.term;
  const [planKind, setPlanKind] = useState<PlanKind>("flat_monthly");
  const [currency, setCurrency] = useState("EGP");
  const [amountMajor, setAmountMajor] = useState("");
  const [studentRate, setStudentRate] = useState("");
  const [monthlyFees, setMonthlyFees] = useState<{ label: string; amount: string }[]>([]);
  const [effectiveDate, setEffectiveDate] = useState(data.todayCairo);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function changeOpen(next: boolean) {
    if (next) {
      const nextCurrency = term?.currency ?? "EGP";
      const factor = minorFactor(nextCurrency);
      setCurrency(nextCurrency);
      setPlanKind(term?.planKind ?? "flat_monthly");
      setAmountMajor(term ? String(term.amountMinor / factor) : "");
      setStudentRate(term?.studentRateMinor == null ? "" : String(term.studentRateMinor / factor));
      setMonthlyFees(term?.monthlyFees?.map((fee) => ({
        label: fee.label,
        amount: String(fee.amountMinor / factor),
      })) ?? []);
      setEffectiveDate(data.todayCairo);
      setNote("");
      setError(null);
    }
    setOpen(next);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const amountMinor = majorStringToMinor(amountMajor, currency);
    const studentRateMinor = planKind === "combined_monthly" ? majorStringToMinor(studentRate, currency) : null;
    const fees = monthlyFees.map(({ label, amount }) => ({
      label: label.trim(),
      amountMinor: majorStringToMinor(amount, currency),
    }));
    if (amountMinor === null || (planKind === "combined_monthly" && studentRateMinor === null)
      || fees.some((fee) => !fee.label || fee.amountMinor === null)) {
      setError("Enter a valid non-negative monetary amount.");
      return;
    }
    setSaving(true);
    setError(null);
    const res = await recordBillingTerm({
      academyId: data.academy.id,
      planKind,
      currency,
      amountMinor,
      studentRateMinor,
      monthlyFees: fees,
      effectiveDate,
      note: note.trim() || null,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setAmountMajor("");
    setNote("");
    setOpen(false);
    await onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <HugeiconsIcon icon={Add01Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
          Set plan
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record commercial plan version</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="plan-kind">Plan structure</Label>
            <Select value={planKind} onValueChange={(v) => setPlanKind(v as PlanKind)}>
              <SelectTrigger id="plan-kind"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="flat_monthly">Flat monthly</SelectItem>
                <SelectItem value="per_student_monthly">Per student / month</SelectItem>
                <SelectItem value="combined_monthly">Flat + per student</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="plan-currency">Currency</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="plan-currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CURRENCY_OPTIONS.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-amount">{planKind === "per_student_monthly" ? "Monthly rate per student" : "Flat monthly fee"} ({currency})</Label>
              <Input
                id="plan-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={amountMajor}
                onChange={(e) => setAmountMajor(e.target.value)}
                required
              />
            </div>
          </div>
          {planKind === "combined_monthly" && (
            <div className="space-y-1.5">
              <Label htmlFor="plan-student-rate">Monthly rate per student ({currency})</Label>
              <Input id="plan-student-rate" inputMode="decimal" value={studentRate}
                onChange={(event) => setStudentRate(event.target.value)} required />
            </div>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Monthly fees</legend>
            {monthlyFees.map((fee, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)_auto] items-end gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`plan-fee-label-${index}`}>Fee name</Label>
                  <Input id={`plan-fee-label-${index}`} value={fee.label} maxLength={100} required
                    onChange={(event) => setMonthlyFees(monthlyFees.map((item, i) =>
                      i === index ? { ...item, label: event.target.value } : item))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`plan-fee-amount-${index}`}>Amount ({currency})</Label>
                  <Input id={`plan-fee-amount-${index}`} inputMode="decimal" value={fee.amount} required
                    onChange={(event) => setMonthlyFees(monthlyFees.map((item, i) =>
                      i === index ? { ...item, amount: event.target.value } : item))} />
                </div>
                <Button type="button" variant="ghost" size="sm" aria-label={`Remove monthly fee ${index + 1}`}
                  onClick={() => setMonthlyFees(monthlyFees.filter((_, i) => i !== index))}>
                  Remove
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" disabled={monthlyFees.length >= 20}
              onClick={() => setMonthlyFees([...monthlyFees, { label: "", amount: "" }])}>
              Add monthly fee
            </Button>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor="plan-effective">Effective date (Cairo)</Label>
            <Input
              id="plan-effective"
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-note">Note</Label>
            <Input id="plan-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving && <HugeiconsIcon icon={Loading03Icon} size={15} strokeWidth={1.5} className="mr-1.5 animate-spin" aria-hidden="true" />}
              Save plan version
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmQuantityDialog({ data, onSaved }: { data: AdminCustomerDetail; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(
    data.currentEstimate.quantity ? String(data.currentEstimate.quantity.quantity) : "",
  );
  const [effectiveDate, setEffectiveDate] = useState(data.todayCairo);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(quantity);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setError("Enter a non-negative integer billing quantity.");
      return;
    }
    setSaving(true);
    setError(null);
    const res = await confirmBillingQuantity({
      academyId: data.academy.id,
      quantity: parsed,
      effectiveDate,
      note: note.trim() || null,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setNote("");
    setOpen(false);
    await onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" className="gap-1.5">
          <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
          Confirm quantity
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm billing quantity</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="qty-value">Confirmed student quantity</Label>
            <Input
              id="qty-value"
              type="number"
              min={0}
              step={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qty-effective">Effective date (Cairo)</Label>
            <Input
              id="qty-effective"
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qty-note">Note</Label>
            <Input id="qty-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving && <HugeiconsIcon icon={Loading03Icon} size={15} strokeWidth={1.5} className="mr-1.5 animate-spin" aria-hidden="true" />}
              Confirm quantity
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ChargesSection({ data, canEdit, onSaved }: {
  data: AdminCustomerDetail;
  canEdit: boolean;
  onSaved: () => Promise<void>;
}) {
  const charges = data.charges ?? [];
  return (
    <Card className="overflow-hidden rounded-xl p-0 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
        <h2 className="text-sm font-semibold">One-time charges</h2>
        {canEdit && <RecordChargeDialog key={data.academy.id} data={data} onSaved={onSaved} />}
      </div>
      {charges.length === 0 ? (
        <Empty className="border-none py-10">
          <EmptyHeader><EmptyTitle>No one-time charges recorded</EmptyTitle></EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader><TableRow>
            <TableHead>Effective</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Recorded by</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {charges.map((charge) => (
              <TableRow key={charge.id}>
                <TableCell className="whitespace-nowrap tabular-nums">{formatCairoDate(charge.effectiveDate)}</TableCell>
                <TableCell>{charge.kind === "order" ? "Order" : "Fee"}</TableCell>
                <TableCell>{charge.label}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoneyMinor(charge.amountMinor, charge.currency)}</TableCell>
                <TableCell>{charge.actorName ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}

function RecordChargeDialog({ data, onSaved }: { data: AdminCustomerDetail; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<BillingChargeKind>("fee");
  const [label, setLabel] = useState("");
  const [currency, setCurrency] = useState(data.currentEstimate.currency ?? "EGP");
  const [amount, setAmount] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(data.todayCairo);
  const [requestId, setRequestId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amountMinor = majorStringToMinor(amount, currency);
    if (!amountMinor || !label.trim()) {
      setError("Enter a name and a positive amount.");
      return;
    }
    setSaving(true);
    setError(null);
    const chargeRequestId = requestId ?? crypto.randomUUID();
    setRequestId(chargeRequestId);
    try {
      const result = await recordBillingCharge({
        academyId: data.academy.id, kind, label, currency, amountMinor, effectiveDate, requestId: chargeRequestId,
      });
      if (!result.ok) {
        setRequestId(undefined);
        setError(result.message);
        return;
      }
      setRequestId(undefined);
      setLabel("");
      setAmount("");
      setOpen(false);
      await onSaved();
    } catch {
      setError("Unable to confirm the charge. Retry with the same details.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">Add charge</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Record one-time charge</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="charge-kind">Type</Label>
            <Select value={kind} onValueChange={(value) => setKind(value as BillingChargeKind)}>
              <SelectTrigger id="charge-kind"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="fee">Fee</SelectItem>
                <SelectItem value="order">Order</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="charge-name">Name</Label>
            <Input id="charge-name" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="charge-currency">Currency</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="charge-currency"><SelectValue /></SelectTrigger>
                <SelectContent>{CURRENCY_OPTIONS.map((code) => (
                  <SelectItem key={code} value={code}>{code}</SelectItem>
                ))}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="charge-amount">Amount ({currency})</Label>
              <Input id="charge-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="charge-date">Effective date (Cairo)</Label>
            <Input id="charge-date" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} required />
          </div>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter><Button type="submit" disabled={saving}>Save charge</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
