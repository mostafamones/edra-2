import { Badge } from "@/components/ui/badge";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { IconLink } from "@/components/shared/icons";
import { artworkLook } from "@/lib/artwork";
import { cn } from "@/lib/utils";

import { ACADEMY_ICONS } from "../../icons";

export function academyIcon(icon: string) {
  return ACADEMY_ICONS[icon as keyof typeof ACADEMY_ICONS] ?? ACADEMY_ICONS.school;
}

/** How the academy appears to others, updated as the fields change. The logo tile follows the banner's gradient. */
export function ProfilePreview({ icon, name, subject, slug, bannerArtwork, bannerColor, className }: {
  icon: string; name: string; subject: string; slug: string; bannerArtwork: string; bannerColor: string | null; className?: string;
}) {
  const { Icon } = academyIcon(icon);
  const look = artworkLook(bannerArtwork, bannerColor);
  return (
    <div aria-label="Preview" role="figure" className={cn("overflow-hidden rounded-xl bg-card", className)}>
      <ArtworkArt artwork={bannerArtwork} color={bannerColor} className="h-32" />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <div className="flex items-start gap-3">
          <span className="relative z-10 -mt-6 flex size-18 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground ring-3 ring-card"
            style={look ? { background: look.background, color: look.accent } : undefined}>
            <Icon className="size-9" aria-hidden="true" />
          </span>
          <div className="grid min-w-0 pt-2.5">
            <p dir="auto" className={cn("truncate font-heading text-lg font-semibold", !name.trim() && "text-muted-foreground")}>
              {name.trim() || "Academy name"}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          <Badge dir="auto" variant="secondary" className={cn("max-w-full", !subject.trim() && "text-muted-foreground")}>
            <span className="truncate">{subject.trim() || "Subject"}</span>
          </Badge>
          <p dir="ltr" className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
            <IconLink className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">goedra.com/{slug}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
