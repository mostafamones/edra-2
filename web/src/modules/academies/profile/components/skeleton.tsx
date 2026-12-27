import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/** The Profile form: Identity and Contact beside the preview card, as `ProfileForm` lays them out. */
export function AcademyProfileSkeleton() {
  return (
    <SettingsSkeleton label="Loading academy profile" className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-10">
        <section className="flex flex-col gap-5">
          <div className="flex min-h-8 items-center"><Skeleton className="h-4 w-20" /></div>
          <div className="flex flex-col gap-4">
            <Field><div className="flex gap-1.5"><Skeleton className="size-10 shrink-0" /><Skeleton className="h-10 flex-1" /></div></Field>
            <Field><Skeleton className="h-10 w-full" /></Field>
            <Field><Skeleton className="h-18 w-full" /></Field>
          </div>
        </section>
        <section className="flex flex-col gap-5">
          <div className="flex min-h-8 items-center justify-between gap-3"><Skeleton className="h-4 w-20" /><Skeleton className="h-8 w-28" /></div>
          <div className="flex flex-col gap-2">
            {["w-16", "w-24"].map(label => (
              <div key={label} className="flex items-center justify-between gap-4">
                <div className="flex h-10 items-center gap-2"><Skeleton className="size-5 rounded-full" /><Skeleton className={`h-3.5 ${label}`} /></div>
                <Skeleton className="h-10 w-full max-w-64" />
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="order-first flex flex-col gap-2 lg:order-none">
        <div className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></div>
        <div className="overflow-hidden rounded-xl bg-card">
          <Skeleton className="h-24 rounded-none" />
          <div className="flex flex-col gap-3 px-5 pb-5">
            <div className="flex items-start gap-3">
              <Skeleton className="relative -mt-6 size-18 shrink-0 rounded-2xl ring-3 ring-card" />
              <div className="flex h-7 items-center pt-2.5"><Skeleton className="h-5 w-32" /></div>
            </div>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-5 w-20 rounded-sm" />
          </div>
        </div>
      </div>
    </SettingsSkeleton>
  );
}

function Field({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-2"><Skeleton className="h-3.5 w-14" />{children}</div>;
}

/** Ownership: the current owner, transfer (coming soon) and the danger zone. */
export function AcademyOwnershipSkeleton() {
  return (
    <SettingsSkeleton label="Loading ownership">
      <SkeletonGroup title="w-28"><SkeletonRow title="w-40" control="h-4 w-8" /></SkeletonGroup>
      <SkeletonGroup title="w-36" action="h-5 w-24 rounded-sm"><div className="flex min-h-16 items-center px-6 py-5"><Skeleton className="h-8 w-36" /></div></SkeletonGroup>
      <SkeletonGroup title="w-28"><SkeletonRow title="w-32" control="h-8 w-32" /></SkeletonGroup>
    </SettingsSkeleton>
  );
}
