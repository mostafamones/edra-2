import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { newUuid } from "@/lib/uuid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FloatingSheet, FloatingSheetContent, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { unwrapContent, type ContentResult } from "../types";
import { changeCouponPrefix, createCouponType, deleteCouponType, renameCouponType, setCouponTypeColor } from "./actions";
import { CouponColorPicker, CouponTag } from "./colors";
import type { CouponColor, CouponScope, CouponType } from "./types";

export type ManagedType = CouponType & { virtual?: boolean; tint: CouponColor };
type View = { kind: "list" } | { kind: "edit"; type: ManagedType } | { kind: "new"; color: CouponColor };

/**
 * Managers' coupon types for the open year, as in the instructor companion: a list, and a form per type for its name,
 * prefix and color. Deleting keeps issued coupons in history. Every write keeps its request id until its input changes.
 */
export function CouponTypesSheet({ open, onOpenChange, academyId, scope, types, nextColor, onChanged }: {
  open: boolean; onOpenChange: (open: boolean) => void; academyId: string; scope: CouponScope; types: ManagedType[]; nextColor: CouponColor;
  onChanged: () => Promise<void>;
}) {
  const [view, setView] = useState<View>({ kind: "list" });
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ManagedType | null>(null);
  const request = useRef<{ key: string; id: string } | null>(null);
  function requestId(key: string) {
    if (request.current?.key !== key) request.current = { key, id: newUuid() };
    return request.current.id;
  }
  const scopeArgs = { academyId, yearId: scope.yearId, levelId: scope.levelId, trackId: scope.trackId };

  async function run(steps: Array<() => Promise<ContentResult<unknown>>>, done: string) {
    setBusy(true);
    try {
      for (const step of steps) { unwrapContent(await step()); request.current = null; }
      toast.success(done);
      await onChanged();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the coupon type.");
      return false;
    } finally { setBusy(false); }
  }

  async function save(type: ManagedType, change: { name: string; prefix: string; color: CouponColor }) {
    const steps: Array<() => Promise<ContentResult<unknown>>> = [];
    if (!type.virtual && change.name !== type.name) steps.push(() => renameCouponType({ academyId, typeId: type.id, name: change.name, requestId: requestId(`rename:${type.id}:${change.name}`) }));
    if (change.prefix !== type.prefix) steps.push(() => changeCouponPrefix({ ...scopeArgs, typeId: type.virtual ? null : type.id, prefix: change.prefix, requestId: requestId(`prefix:${type.id}:${change.prefix}`) }));
    // Setting a color stores a value, so it needs no request id; a null type is the not-yet-created Regular.
    if (change.color !== type.tint) steps.push(() => setCouponTypeColor({ ...scopeArgs, typeId: type.virtual ? null : type.id, color: change.color }));
    if (!steps.length) return setView({ kind: "list" });
    if (await run(steps, "Coupon type saved.")) setView({ kind: "list" });
  }
  async function create(change: { name: string; prefix: string; color: CouponColor }) {
    const ok = await run([async () => {
      const result = await createCouponType({ ...scopeArgs, name: change.name, prefix: change.prefix, requestId: requestId(`create:${scope.id}:${change.name}:${change.prefix}`) });
      if (!result.ok) return result;
      return setCouponTypeColor({ ...scopeArgs, typeId: result.value.id, color: change.color });
    }], "Coupon type created.");
    if (ok) setView({ kind: "list" });
  }
  async function remove() {
    if (!deleting) return;
    if (await run([() => deleteCouponType({ academyId, typeId: deleting.id, requestId: requestId(`delete:${deleting.id}`) })], "Coupon type deleted.")) {
      setDeleting(null);
      setView({ kind: "list" });
    }
  }

  const title = view.kind === "list" ? "Coupon types" : view.kind === "new" ? "New type" : "Edit type";
  return <>
    <FloatingSheet open={open} onOpenChange={next => { if (busy) return; onOpenChange(next); if (!next) setView({ kind: "list" }); }}>
      <FloatingSheetContent aria-describedby={undefined} className="gap-0">
        <FloatingSheetHeader className="shrink-0 flex-row items-center gap-1 border-b px-6 py-5 pr-16">
          {view.kind !== "list" && (
            <Button type="button" variant="ghost" size="icon-sm" className="-ms-2 text-muted-foreground" aria-label="Back to coupon types" disabled={busy} onClick={() => setView({ kind: "list" })}>
              <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
            </Button>
          )}
          <FloatingSheetTitle className="text-xl">{title}</FloatingSheetTitle>
        </FloatingSheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
          {view.kind === "list" && <>
            <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border">
              {types.map(type => (
                <li key={type.id}>
                  <button type="button" onClick={() => setView({ kind: "edit", type })}
                    className="flex w-full items-center gap-3 px-4 py-3 text-start outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50">
                    <CouponTag color={type.tint} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span dir="auto" className="truncate text-sm font-medium">{type.name}</span>
                      <span className="text-xs tracking-wider text-muted-foreground">{type.prefix}</span>
                    </span>
                    {type.isDefault && <Badge variant="secondary" className="shrink-0 text-muted-foreground">Default</Badge>}
                    <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <Button type="button" variant="outline" className="self-start" onClick={() => setView({ kind: "new", color: nextColor })}>
              <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />New type
            </Button>
          </>}
          {view.kind === "edit" && (
            <TypeForm key={view.type.id} initial={{ name: view.type.name, prefix: view.type.prefix, color: view.type.tint }} busy={busy}
              nameLocked={Boolean(view.type.virtual)} submitLabel="Save" onSubmit={change => void save(view.type, change)}
              onDelete={!view.type.virtual && !view.type.isDefault ? () => setDeleting(view.type) : undefined} />
          )}
          {view.kind === "new" && (
            <TypeForm initial={{ name: "", prefix: "", color: view.color }} busy={busy} submitLabel="Create type" onSubmit={change => void create(change)} />
          )}
        </div>
      </FloatingSheetContent>
    </FloatingSheet>
    <AlertDialog open={Boolean(deleting)} onOpenChange={next => { if (!next && !busy) setDeleting(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle><AlertDialogDescription>Issued coupons stay in history. No new coupons can be generated for this type.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={e => { e.preventDefault(); void remove(); }}>Delete type</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

/** Name, prefix (two to four letters) and color, with Save and an optional Delete. */
function TypeForm({ initial, busy, nameLocked, submitLabel, onSubmit, onDelete }: {
  initial: { name: string; prefix: string; color: CouponColor }; busy: boolean; nameLocked?: boolean; submitLabel: string;
  onSubmit: (change: { name: string; prefix: string; color: CouponColor }) => void; onDelete?: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [prefix, setPrefix] = useState(initial.prefix);
  const [color, setColor] = useState(initial.color);
  const [touched, setTouched] = useState(false);
  const nameError = touched && !name.trim() ? "Enter a name." : undefined;
  const prefixError = touched && !/^[A-Z]{2,4}$/.test(prefix) ? "Enter two to four letters." : undefined;
  return (
    <form className="flex flex-col gap-5" onSubmit={e => {
      e.preventDefault(); setTouched(true);
      if (name.trim() && /^[A-Z]{2,4}$/.test(prefix)) onSubmit({ name: name.trim(), prefix, color });
    }}>
      <fieldset disabled={busy} className="flex flex-col gap-5">
        <Field data-invalid={Boolean(nameError)}>
          <FieldLabel htmlFor="coupon-type-name">Name</FieldLabel>
          <Input id="coupon-type-name" dir="auto" maxLength={80} autoFocus={!initial.name} disabled={nameLocked} value={name} aria-invalid={Boolean(nameError)} onChange={e => setName(e.target.value)} />
          <FieldError>{nameError}</FieldError>
        </Field>
        <Field data-invalid={Boolean(prefixError)}>
          <FieldLabel htmlFor="coupon-type-prefix">Prefix</FieldLabel>
          <Input id="coupon-type-prefix" maxLength={4} className="w-28 uppercase tracking-wider" value={prefix} aria-invalid={Boolean(prefixError)} onChange={e => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
          <FieldError>{prefixError}</FieldError>
        </Field>
        <Field>
          <FieldLabel>Color</FieldLabel>
          <CouponColorPicker label="Color" value={color} onChange={setColor} />
        </Field>
      </fieldset>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy}>{submitLabel}</Button>
        {onDelete && <Button type="button" variant="ghost" className="ms-auto text-destructive hover:text-destructive" disabled={busy} onClick={onDelete}>Delete type</Button>}
      </div>
    </form>
  );
}
