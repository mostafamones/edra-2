import Link from "@/components/shared/link";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { SectionHeader } from "@/components/shared/section-header";
import { IconLogout } from "@/components/shared/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { artworkLook } from "@/lib/artwork";
import { publicHref } from "@/lib/routing";
import { cn } from "@/lib/utils";
import type { AcademyEntry } from "@/modules/academies";
import { AcademyGate, useAuth } from "@/modules/auth";
import { AcademyIcon } from "@/modules/navigation";

import { ROLE_LABELS } from "../format";

/** Every academy the signed-in person belongs to, the current one first. Leaving is not built yet. */
export function MembershipPage() {
  return <AcademyGate>{(academy) => <Membership key={academy.id} currentId={academy.id} />}</AcademyGate>;
}

function Membership({ currentId }: { currentId: string }) {
  const { academies, setActiveAcademy } = useAuth();
  const current = academies.find((academy) => academy.id === currentId);
  const others = academies.filter((academy) => academy.id !== currentId).sort((a, b) => a.name.localeCompare(b.name));
  const ordered = current ? [current, ...others] : others;

  return (
    <section className="flex flex-col gap-2">
        <SectionHeader as="h2" size="base" title="Academies" />
        <ul className="grid gap-4 sm:grid-cols-2">
          {ordered.map((academy) => (
            <li key={academy.id}>
              <AcademyCard academy={academy} current={academy.id === currentId} onOpen={() => setActiveAcademy(academy)} />
            </li>
          ))}
        </ul>
    </section>
  );
}

/** The academy's banner with its icon tile on the banner's gradient, like the profile preview. Other academies open on click. */
function AcademyCard({ academy, current, onOpen }: { academy: AcademyEntry; current: boolean; onOpen: () => void }) {
  const look = artworkLook(academy.bannerArtwork, academy.bannerColor);
  const body = (
    <>
      <ArtworkArt artwork={academy.bannerArtwork} color={academy.bannerColor} className="h-20" />
      <div className="flex items-start gap-3 px-4 pb-4">
        <span className="relative z-10 -mt-5 flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground ring-3 ring-card"
          style={look ? { background: look.background, color: look.accent } : undefined}>
          <AcademyIcon icon={academy.icon} className="size-6" />
        </span>
        <div className="grid min-w-0 flex-1 gap-1 pt-2">
          <p dir="auto" className="truncate font-heading font-semibold">{academy.name}</p>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary">{ROLE_LABELS[academy.role]}</Badge>
            {current && <Badge variant="outline">Current</Badge>}
          </div>
        </div>
      </div>
    </>
  );

  const card = "block overflow-hidden rounded-xl bg-card";
  return (
    <div className="group/academy relative">
      {current ? <div aria-current="true" className={card}>{body}</div> : (
        <Link href={publicHref("/app", academy.slug)} onClick={onOpen} aria-label={`Open ${academy.name}`}
          className={cn(card, "outline-none transition-shadow hover:ring-1 hover:ring-foreground/15 focus-visible:ring-3 focus-visible:ring-ring/50")}>
          {body}
        </Link>
      )}
      <LeaveButton name={academy.name} owner={academy.role === "owner"} />
    </div>
  );
}

/** Shown on hover or focus over the banner. Leaving is not built yet, so it stays disabled; an Owner must transfer ownership first. */
function LeaveButton({ name, owner }: { name: string; owner: boolean }) {
  const reason = owner ? "Transfer ownership first" : "Coming soon";
  return (
    <Tooltip delayDuration={400}>
      {/* Disabled buttons don't receive pointer or focus events, so the wrapper carries the tooltip. */}
      <TooltipTrigger asChild>
        <span tabIndex={0} aria-label={`Leave ${name}, ${reason.toLowerCase()}`}
          className="absolute top-2 right-2 rounded-md opacity-0 outline-none transition-opacity group-hover/academy:opacity-100 group-focus-within/academy:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:opacity-100">
          <Button type="button" size="icon-sm" variant="secondary" disabled tabIndex={-1} aria-hidden="true">
            <IconLogout />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>Leave academy · {reason}</TooltipContent>
    </Tooltip>
  );
}
