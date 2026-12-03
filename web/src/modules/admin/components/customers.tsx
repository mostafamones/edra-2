import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rise } from "@/lib/rise";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Building03Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FilterRemoveIcon,
  Search01Icon,
  SearchSlashIcon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { QueryContent } from "@/components/shared/query-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminCustomersOptions, clearAdminQueryCache, isAdminDeniedError } from "../queries";
import {
  CUSTOMER_STATUS_LABELS,
  PLAN_KIND_LABELS,
  formatCairoDate,
  formatMoneyMinor,
  formatPlanRate,
  type AdminCustomerList,
  type BillingEstimate,
} from "../types";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

type StatusFilter = "all" | "prospect" | "trial" | "active" | "paused" | "churned";
type PlanFilter = "all" | "flat_monthly" | "per_student_monthly" | "combined_monthly" | "none" | "missing_quantity";

const PAGE_LIMIT = 25;

function renderEstimateSummary(estimate: BillingEstimate) {
  if (estimate.status === "available" && estimate.currency && estimate.monthlyMinor !== null) {
    return (
      <span className="font-medium tabular-nums">
        {formatMoneyMinor(estimate.monthlyMinor, estimate.currency)}
      </span>
    );
  }
  if (estimate.reason === "missing_confirmed_quantity") {
    return <Badge variant="destructive" className="text-[11px] font-normal">Unavailable · Missing quantity</Badge>;
  }
  return <span className="text-xs text-muted-foreground">No active plan</span>;
}

/** MRR, paying academies and billed students, drawn like the overview stat cards. */
function BillingStats({ totals }: { totals: AdminCustomerList["currencyTotals"] }) {
  // Headline the currency most academies pay in; other currencies trail as a small line.
  const [main, ...others] = [...totals].sort((a, b) => b.estimatedAcademyCount - a.estimatedAcademyCount);
  const academies = totals.reduce((sum, row) => sum + row.estimatedAcademyCount, 0);
  const missing = totals.reduce((sum, row) => sum + row.missingQuantityCount, 0);
  // Only students Edra bills academies for; students paying Edra directly will be counted separately.
  const students = totals.reduce((sum, row) => sum + row.billedStudentCount, 0);
  const stats = [
    {
      label: "MRR",
      value: formatMoneyMinor(main.totalMonthlyMinor, main.currency),
      detail: others.length > 0 ? `+ ${others.map((row) => formatMoneyMinor(row.totalMonthlyMinor, row.currency)).join(" · ")}` : null,
    },
    {
      label: "Paying academies",
      value: academies.toLocaleString(),
      detail: missing > 0 ? `${missing} missing quantity` : null,
    },
    {
      label: "Paying students",
      value: students.toLocaleString(),
      detail: main.billedStudentCount > 0
        ? `${formatMoneyMinor(Math.round(main.billedStudentMonthlyMinor / main.billedStudentCount), main.currency)} avg / student`
        : null,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {stats.map((stat, index) => (
        <Card key={stat.label} className="rise-in gap-0 rounded-xl p-0 shadow-none" style={rise(index + 1)}>
          <div className="flex flex-col gap-1.5 p-5">
            <span className="text-sm text-muted-foreground">{stat.label}</span>
            <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>
            <span className="block h-4 text-xs text-muted-foreground tabular-nums">{stat.detail}</span>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function AdminCustomersView() {
  const access = useAdminAccess();
  const queryClient = useQueryClient();

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [plan, setPlan] = useState<PlanFilter>("all");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const customersQuery = useQuery(adminCustomersOptions(access.userId, {
    search,
    status,
    plan,
    limit: PAGE_LIMIT,
    offset,
  }));

  if (customersQuery.error && isAdminDeniedError(customersQuery.error)) {
    clearAdminQueryCache(queryClient);
    return <AdminAccessDeniedView reason="Platform admin verification expired or was revoked." />;
  }

  const data = customersQuery.data;
  const hasFilters = Boolean(searchInput.trim() || status !== "all" || plan !== "all");
  const pageCount = data ? Math.max(1, Math.ceil(data.total / PAGE_LIMIT)) : 1;
  const currentPage = Math.floor(offset / PAGE_LIMIT) + 1;

  function resetFilters() {
    setSearchInput("");
    setSearch("");
    setStatus("all");
    setPlan("all");
    setOffset(0);
  }

  return (
    <div className="page-shell max-w-none py-[var(--page-padding-x)]">
      <h1 className="sr-only">Customers</h1>

      {data && data.currencyTotals.length > 0 && <BillingStats totals={data.currencyTotals} />}

      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="h-9 w-full sm:w-72">
          <InputGroupAddon>
            <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search customers"
            placeholder="Search academy, slug, or contact"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </InputGroup>

        <Select value={status} onValueChange={(v) => { setStatus(v as StatusFilter); setOffset(0); }}>
          <SelectTrigger aria-label="Filter by customer status" className="h-9 w-[10rem]">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="prospect">Prospect</SelectItem>
            <SelectItem value="trial">Trial</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="paused">Paused</SelectItem>
            <SelectItem value="churned">Churned</SelectItem>
          </SelectContent>
        </Select>

        <Select value={plan} onValueChange={(v) => { setPlan(v as PlanFilter); setOffset(0); }}>
          <SelectTrigger aria-label="Filter by billing plan" className="h-9 w-[12rem]">
            <SelectValue placeholder="All plans" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All plans</SelectItem>
            <SelectItem value="flat_monthly">Flat monthly</SelectItem>
            <SelectItem value="per_student_monthly">Per student / month</SelectItem>
            <SelectItem value="combined_monthly">Flat + per student</SelectItem>
            <SelectItem value="missing_quantity">Missing quantity</SelectItem>
            <SelectItem value="none">No plan</SelectItem>
          </SelectContent>
        </Select>

        {hasFilters && (
          <Button type="button" variant="ghost" size="sm" onClick={resetFilters} className="h-9 gap-1.5">
            <HugeiconsIcon icon={FilterRemoveIcon} size={15} strokeWidth={1.5} aria-hidden="true" />
            Clear filters
          </Button>
        )}
      </div>

      <QueryContent
        query={customersQuery}
        label="customers"
        isEmpty={() => false}
        emptyTitle="No academies"
      >
        {(loaded) => (
          <div className="min-w-0">
            {loaded.items.length === 0 ? (
              <Empty className="py-14">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HugeiconsIcon
                      icon={hasFilters ? SearchSlashIcon : Building03Icon}
                      size={20}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </EmptyMedia>
                  <EmptyTitle>{hasFilters ? "No matching academies" : "No academies yet"}</EmptyTitle>
                </EmptyHeader>
                {hasFilters && (
                  <EmptyContent>
                    <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                      Clear filters
                    </Button>
                  </EmptyContent>
                )}
              </Empty>
            ) : (
              <>
                <div className="divide-y md:hidden">
                  {loaded.items.map((item) => (
                    <Link
                      key={item.academyId}
                      href={`/customers/${item.academyId}`}
                      className="block space-y-2 py-4 transition-colors hover:bg-muted/30"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="block font-medium">{item.name}</span>
                          <span className="block text-xs text-muted-foreground">/{item.slug}</span>
                        </div>
                        <Badge variant="outline" className="text-[11px] font-normal">
                          {CUSTOMER_STATUS_LABELS[item.customerStatus]}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                        <span>{item.activeStudents} students · {item.activeStaff} staff</span>
                        {renderEstimateSummary(item.estimate)}
                      </div>
                    </Link>
                  ))}
                </div>

                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Academy</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead className="text-right">Confirmed qty</TableHead>
                        <TableHead className="text-right">Active students / staff</TableHead>
                        <TableHead className="text-right">Estimated monthly billing</TableHead>
                        <TableHead>Follow-up</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {loaded.items.map((item) => (
                        <TableRow key={item.academyId}>
                          <TableCell>
                            <Link href={`/customers/${item.academyId}`} className="block font-medium hover:underline">
                              {item.name}
                            </Link>
                            <span className="block text-xs text-muted-foreground">/{item.slug}</span>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-xs font-normal">
                              {CUSTOMER_STATUS_LABELS[item.customerStatus]}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm">
                            {item.estimate.term ? (
                              <span>
                                {PLAN_KIND_LABELS[item.estimate.term.planKind]} ({formatPlanRate(item.estimate.term)})
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.estimate.quantity ? item.estimate.quantity.quantity.toLocaleString() : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.activeStudents} / {item.activeStaff}
                          </TableCell>
                          <TableCell className="text-right">
                            {renderEstimateSummary(item.estimate)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular-nums">
                            {item.followUpAt ? formatCairoDate(item.followUpAt) : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {loaded.total > PAGE_LIMIT && (
                  <div className="flex items-center justify-between border-t py-3 text-xs text-muted-foreground tabular-nums">
                    <span>
                      Page {currentPage} of {pageCount} ({loaded.total} total)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={offset === 0}
                        onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}
                      >
                        <HugeiconsIcon icon={ChevronLeftIcon} size={15} strokeWidth={1.5} aria-hidden="true" />
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={offset + PAGE_LIMIT >= loaded.total}
                        onClick={() => setOffset(offset + PAGE_LIMIT)}
                      >
                        Next
                        <HugeiconsIcon icon={ChevronRightIcon} size={15} strokeWidth={1.5} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </QueryContent>
    </div>
  );
}
