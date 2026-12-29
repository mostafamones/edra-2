import type { ComponentProps, ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { IconLink } from "@/components/shared/icons";
import { artworkLook } from "@/lib/artwork";
import { cn } from "@/lib/utils";

import { AcademyIconPicker } from "../../components/icon-picker";
import { BannerPicker, type BannerValue } from "./banner";
import { academyIcon } from "./preview";

/**
 * The academy's profile card, edited in place: the name is an input styled as the heading, the icon tile opens the
 * icon picker and the banner has a Change banner button. Subject and the link show as they appear to others.
 */
export function ProfileCard({ icon, onIconChange, nameInput, nameError, banner, onBannerChange, bannerPreview, subject, slug, disabled, readOnly }: {
  icon: string;
  onIconChange: (icon: string) => void;
  nameInput: ComponentProps<"input">;
  nameError?: string;
  banner: BannerValue;
  onBannerChange: (banner: BannerValue) => void;
  bannerPreview: (draft: BannerValue) => ReactNode;
  subject: string;
  slug: string;
  /** Saving: controls stay but are disabled. */
  disabled: boolean;
  /** Viewers who can't edit: no edit controls at all. */
  readOnly: boolean;
}) {
  const look = artworkLook(banner.artwork, banner.color);
  return (
    <div className="overflow-hidden rounded-xl bg-card">
      <ArtworkArt artwork={banner.artwork} color={banner.color} className="h-32">
        {/* The whole banner opens the picker; its Change banner label shows on hover, focus and touch screens. */}
        {!readOnly && <BannerPicker value={banner} onChange={onBannerChange} disabled={disabled} preview={bannerPreview} />}
      </ArtworkArt>
      <div className="flex flex-col gap-3 px-5 pb-5">
        <div className="flex items-start gap-3">
          <IconPicker value={icon} onChange={onIconChange} disabled={disabled || readOnly} style={look ? { background: look.background, color: look.accent } : undefined} />
          <div className="flex min-w-0 flex-1 flex-col gap-1 pt-2">
            <input id="academy-name" dir="auto" aria-label="Name" placeholder="Academy name" autoComplete="organization" required maxLength={100}
              disabled={disabled} readOnly={readOnly} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? "academy-name-error" : undefined} {...nameInput}
              className="-mx-1.5 h-9 w-full min-w-0 rounded-md bg-transparent px-1.5 font-heading text-lg font-semibold outline-none transition-colors placeholder:text-muted-foreground not-read-only:hover:bg-muted/50 not-read-only:focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none aria-invalid:ring-3 aria-invalid:ring-destructive/30" />
            {nameError && <p id="academy-name-error" role="alert" className="text-xs text-destructive">{nameError}</p>}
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

/** The card's icon tile, on the banner's gradient, as the trigger for the shared icon picker. */
function IconPicker({ value, onChange, disabled, style }: { value: string; onChange: (value: string) => void; disabled: boolean; style?: React.CSSProperties }) {
  const { label, Icon } = academyIcon(value);
  return (
    <Tooltip delayDuration={400}>
      <AcademyIconPicker value={value} onChange={onChange}>
        <TooltipTrigger asChild>
          <button type="button" disabled={disabled} aria-label={`Icon: ${label}`} style={style}
            className="relative z-10 -mt-6 flex size-18 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground ring-3 ring-card outline-none transition-[filter] hover:brightness-110 focus-visible:ring-ring/50 disabled:pointer-events-none data-[state=open]:brightness-110">
            <Icon className="size-9" aria-hidden="true" />
          </button>
        </TooltipTrigger>
      </AcademyIconPicker>
      <TooltipContent>Change icon</TooltipContent>
    </Tooltip>
  );
}
