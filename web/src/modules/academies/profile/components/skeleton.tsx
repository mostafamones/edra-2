import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/** The Profile form: the editable profile card over Details (subject and contacts), as `ProfileForm` lays them out. */
export function AcademyProfileSkeleton() {
  return (
    <SettingsSkeleton label="Loading academy profile">
      <div className="overflow-hidden rounded-xl bg-card">
        <Skeleton className="h-32 rounded-none" />
        <div className="flex flex-col gap-3 px-5 pb-5">
          <div className="flex items-start gap-3">
            <Skeleton className="relative -mt-6 size-18 shrink-0 rounded-2xl ring-3 ring-card" />
            <div className="flex h-9 items-center pt-2"><Skeleton className="h-5 w-40" /></div>
          </div>
          <div className="flex items-center gap-2"><Skeleton className="h-5 w-20 rounded-sm" /><Skeleton className="h-4 w-40" /></div>
        </div>
      </div>
      <section className="flex flex-col gap-5">
        <div className="flex min-h-8 items-center"><Skeleton className="h-4 w-16" /></div>
        <Field><Skeleton className="h-10 w-full" /></Field>
      </section>
      <SkeletonGroup title="w-16" action="h-8 w-28">
        {["w-16", "w-24"].map(label => (
          <div key={label} className="flex items-center justify-between gap-4 px-6 py-4">
            <div className="flex h-10 items-center gap-2"><Skeleton className="size-5 rounded-full" /><Skeleton className={`h-3.5 ${label}`} /></div>
            <Skeleton className="h-10 w-full max-w-80" />
          </div>
        ))}
      </SkeletonGroup>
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
