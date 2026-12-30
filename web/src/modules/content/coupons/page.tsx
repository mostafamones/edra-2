import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { AcademyGate, useAuth } from "@/modules/auth";
import type { AcademyEntry } from "@/modules/academies";
import { copyText } from "@/lib/clipboard";
import { newUuid } from "@/lib/uuid";
import { HeaderActions } from "@/components/shared/header-actions";
import { QueryContent } from "@/components/shared/query-content";
import { SectionHeader } from "@/components/shared/section-header";
import { SettingsSkeleton, SkeletonHeader } from "@/components/shared/settings-skeleton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { unwrapContent } from "../types";
import { issueCoupon } from "./actions";
import { availableCouponTypes, withAcademyScopes } from "./types";
import { GenerateDialog } from "./generate";
import { CouponBatches } from "./batches";
import { couponColor } from "./colors";
import { CouponTicket } from "./ticket";
import { CouponTypesSheet, type ManagedType } from "./types-sheet";
import { couponRootKey, couponOptions, couponBatchesOptions, couponStockOptions } from "./queries";

const FLASH_MS = 950;

export function CouponsPage() {
  const { user } = useAuth();
  return <AcademyGate>{academy => <CouponWorkspace key={`${academy.id}:${user?.id}`} academy={academy} />}</AcademyGate>;
}

type LastCopied = { label: string };

/**
 * Coupons, laid out like the instructor companion: each type of the open year is a ticket whose upper half copies the
 * next code of the rotation every staff member shares and whose stub generates a batch of the type. Below, the last
 * code copied here and the academy's batches as a plain list. Managers manage types from a sheet.
 */
function CouponWorkspace({ academy }: { academy: AcademyEntry }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const cache = useQueryClient();
  const [page, setPage] = useState(0);
  const [generating, setGenerating] = useState<{ typeId?: string; key: number; opener: HTMLElement | null } | null>(null);
  // The dialog unmounts when it closes, so focus goes back to whatever opened it here.
  const openGenerate = (typeId?: string) => setGenerating({ typeId, key: Date.now(), opener: document.activeElement instanceof HTMLElement ? document.activeElement : null });
  const [managing, setManaging] = useState(false);
  const [reuse, setReuse] = useState<ManagedType | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [last, setLast] = useState<LastCopied | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  const rootKey = couponRootKey(userId, academy.id);
  const options = useQuery(couponOptions(userId, academy.id));
  // Coupons are only issued for the open academic year: the newest one, for the whole academy.
  const scope = withAcademyScopes(options.data?.programs.filter(p => !p.closed) ?? [])[0];
  const allTypes = options.data?.types ?? [];
  const types: ManagedType[] = scope ? availableCouponTypes(allTypes, scope).map((type, index) => ({ ...type, tint: couponColor(type, index) })) : [];
  const stock = useQuery(couponStockOptions(userId, academy.id, scope?.yearId ?? null));
  const batches = useQuery({ ...couponBatchesOptions(userId, academy.id, scope?.yearId ?? null, null, "", page), enabled: Boolean(user && options.data) });
  const manager = Boolean(batches.data?.manager);
  const colorOf = (typeName: string) => types.find(t => t.name === typeName)?.tint ?? "green";
  async function refresh() { await cache.invalidateQueries({ queryKey: rootKey }); }

  // The first visit waits for the types, their stock and the first page of batches, so the page appears as one.
  const [settled, setSettled] = useState(false);
  const answered = (query: { data?: unknown; error: unknown }) => query.data !== undefined || Boolean(query.error);
  if (!settled && (options.error || (options.data && answered(batches) && (!scope || answered(stock))))) setSettled(true);

  // Each copy is one request; a retry of the same click would need the same id, so a new click gets a new one.
  async function copyNext(type: ManagedType, again = false) {
    if (issuing || type.virtual) return;
    setIssuing(true);
    try {
      const issued = unwrapContent(await issueCoupon({ academyId: academy.id, typeId: type.id, reuse: again, requestId: newUuid() }));
      if (issued.reuseRequired) { setReuse(type); return; }
      await copyText(issued.label, document.body);
      setLast({ label: issued.label });
      if (flashTimer.current) clearTimeout(flashTimer.current);
      setFlash(type.id);
      flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
      await cache.invalidateQueries({ queryKey: [...rootKey, "stock"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn’t copy the code.");
    } finally { setIssuing(false); }
  }



  return <>
    <HeaderActions>
      <Button id="coupon-new-batch" disabled={!scope || !types.length} onClick={() => openGenerate()}>
        <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />New batch
      </Button>
    </HeaderActions>
    {!settled ? <CouponsSkeleton manager={academy.role !== "instructor"} /> : <QueryContent query={options} label="coupon settings" isEmpty={() => false} emptyTitle="No coupon settings">{() => (
      <div className="flex flex-col gap-8">
        <section aria-labelledby="coupon-types-title" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 px-2">
            <h2 id="coupon-types-title" className="text-base font-semibold">Coupon types</h2>
            {manager && scope && <Button id="coupon-types-manage" variant="ghost" size="sm" className="-me-2 text-muted-foreground" onClick={() => setManaging(true)}>Manage</Button>}
          </div>
          {!scope ? <p className="px-2 text-sm text-muted-foreground">No open academic year</p>
            : !types.length ? <p className="px-2 text-sm text-muted-foreground">No coupon types</p>
            : (
              // Tickets scroll sideways; the row bleeds to the page edge so a partly visible ticket reads as scrollable.
              <div className="-mx-4 flex snap-x gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1 [scrollbar-width:none] sm:-mx-0 sm:px-0">
                {types.map(type => {
                  const counts = type.virtual ? undefined : stock.data?.find(s => s.type_id === type.id);
                  return (
                    <CouponTicket key={type.id} color={type.tint} flashing={flash === type.id} busy={issuing}
                      type={{ key: type.id, name: type.name, prefix: type.prefix, unused: counts?.unused ?? 0, available: counts?.available ?? 0, created: !type.virtual }}
                      onCopy={() => void copyNext(type)} onGenerate={() => openGenerate(type.id)} />
                  );
                })}
              </div>
            )}
          {stock.error && <p role="alert" className="px-2 text-sm text-destructive">Couldn’t load how many codes are left. <button type="button" className="underline underline-offset-4" onClick={() => void stock.refetch()}>Try again</button></p>}
          {last && (
            <p className="flex min-h-11 items-center gap-2 px-2">
              <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} className="size-[1.125rem] shrink-0 text-primary" aria-hidden="true" />
              <span className="text-xs text-muted-foreground">Last copied</span>
              <span dir="ltr" className="min-w-0 flex-1 truncate text-end text-sm tracking-wide">{last.label}</span>
            </p>
          )}
        </section>

        <section aria-labelledby="coupon-batches-title" className="flex flex-col gap-3">
          <SectionHeader as="h2" size="base" title="Batches" />
          <QueryContent query={batches} label="coupon batches" isEmpty={data => data.batches.length === 0} emptyTitle="No coupons">
            {data => <CouponBatches batches={data.batches} colorOf={colorOf} />}
          </QueryContent>
          {(page > 0 || batches.data?.hasMore) && (
            <div className="flex items-center justify-end gap-2">
              <span className="mr-auto text-sm text-muted-foreground">Page {page + 1}</span>
              <Button variant="outline" size="sm" disabled={page === 0 || batches.isFetching} onClick={() => setPage(current => current - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={!batches.data?.hasMore || batches.isFetching} onClick={() => setPage(current => current + 1)}>Next</Button>
            </div>
          )}
        </section>
      </div>
    )}</QueryContent>}

    {generating && (
      <GenerateDialog key={generating.key} open academyId={academy.id} programs={scope ? [scope] : []} allTypes={allTypes} initialTypeId={generating.typeId}
        onOpenChange={next => { if (next) return; const opener = generating.opener; setGenerating(null); requestAnimationFrame(() => opener?.isConnected && opener.focus()); }}
        onGenerated={async () => { setPage(0); await refresh(); }} />
    )}
    {scope && manager && (
      <CouponTypesSheet open={managing} onOpenChange={setManaging} academyId={academy.id} scope={scope} types={types}
        nextColor={couponColor(undefined, types.length)} onChanged={refresh} />
    )}
    <AlertDialog open={Boolean(reuse)} onOpenChange={next => { if (!next) setReuse(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>All codes copied</AlertDialogTitle>
          <AlertDialogDescription>Someone may still redeem the first code. Reusing it could leave one student without access.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="outline" onClick={() => { const type = reuse; setReuse(null); if (type) openGenerate(type.id); }}>Generate fresh coupons</Button>
          <AlertDialogAction variant="destructive" onClick={() => { const type = reuse; setReuse(null); if (type) void copyNext(type, true); }}>Copy first code again</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

/** Mirrors the loaded page: the types header holds Manage for managers, tickets are 10rem tall, and batches have no search. */
function CouponsSkeleton({ manager }: { manager: boolean }) {
  return (
    <SettingsSkeleton label="Loading coupons">
      <div className="flex flex-col gap-3">
        <div className={cn("flex items-center justify-between gap-3 px-2", manager ? "h-8" : "h-6")}>
          <Skeleton className="h-4 w-28" />
          {manager && <Skeleton className="h-5 w-16 rounded-sm" />}
        </div>
        <div className="flex gap-3 overflow-hidden pb-1">
          {[0, 1, 2].map(key => <Skeleton key={key} className="h-40 w-56 shrink-0 rounded-[1.25rem]" />)}
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <SkeletonHeader title="w-20" />
        <div className="divide-y divide-border/60 overflow-hidden rounded-lg border bg-transparent">
          {["w-40", "w-32", "w-36", "w-28"].map(title => (
            <div key={title} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="size-10 shrink-0 rounded-[0.85rem]" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex h-5 items-center"><Skeleton className={`h-3.5 ${title}`} /></div>
                <div className="flex h-4 items-center"><Skeleton className="h-3 w-48" /></div>
              </div>
              <Skeleton className="h-3 w-14" />
            </div>
          ))}
        </div>
      </div>
    </SettingsSkeleton>
  );
}
