import { useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Menu01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  FloatingSheet,
  FloatingSheetClose,
  FloatingSheetContent,
  FloatingSheetHeader,
  FloatingSheetTitle,
  FloatingSheetTrigger,
} from "@/components/ui/floating-sheet";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import { cn } from "@/lib/utils";
import { MarketingBrand } from "../../brand";
import { features, future, mobile, type Entry } from "../../catalog";
import type { NavProps } from "../../nav";

const menus = [
  { label: "Features", items: features, kind: "features" as const },
  { label: "Mobile", items: mobile, kind: "mobile" as const },
  { label: "Soon", items: future, kind: "soon" as const },
] as const;

const mobileNavShots = [
  {
    src: "/marketing/shots/app-staff.webp",
    alt: "Edra for staff iPhone app showing live sessions, assessments and today's classes",
  },
  {
    src: "/marketing/shots/app-student.webp",
    alt: "Edra Student iPhone app showing continue lesson, today's class and results",
  },
] as const;

function RealPhoneThumb({ index }: { index: 0 | 1 }) {
  const shot = mobileNavShots[index];
  const isStaff = index === 0;
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative mx-auto mt-auto w-[142px] translate-y-2 overflow-hidden rounded-t-[24px] border-x-[4px] border-t-[4px] bg-black shadow-2xl transition-transform duration-300 ease-out",
        isStaff
          ? "border-[#1d4230] -rotate-2 motion-safe:group-hover/tile:translate-y-0.5 motion-safe:group-hover/tile:rotate-0"
          : "border-[#2a2d2c] rotate-2 motion-safe:group-hover/tile:translate-y-0.5 motion-safe:group-hover/tile:rotate-0",
      )}
    >
      <div className="pointer-events-none absolute top-[5px] left-1/2 z-10 h-[8px] w-[36px] -translate-x-1/2 rounded-full bg-black ring-1 ring-white/10" />
      <img
        src={shot.src}
        alt=""
        width={1206}
        height={2622}
        className="block aspect-[1206/1140] h-auto w-full object-cover object-top"
      />
    </div>
  );
}

function MenuTile({
  entry,
  kind,
  index,
}: {
  entry: Entry;
  kind: "features" | "mobile" | "soon";
  index: number;
}) {
  if (kind === "mobile") {
    const isStaff = index === 0;
    return (
      <NavigationMenuLink
        asChild
        className="block h-full rounded-xl p-0 hover:bg-transparent focus:bg-transparent"
      >
        <a
          href={entry.href}
          className={cn(
            "group/tile flex h-full flex-col justify-between overflow-hidden rounded-xl border px-4 pt-3.5 pb-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            isStaff
              ? "border-emerald-400/20 bg-gradient-to-b from-[#0c2b1b] via-[#081911] to-[#060907] text-white hover:border-emerald-400/40"
              : "border-border bg-muted/50 text-foreground hover:border-primary/35 dark:border-white/[0.09] dark:bg-[#111312] dark:hover:border-white/20",
          )}
        >
          <div>
            <span className="flex items-center gap-2 font-heading text-[13px] font-semibold">
              <HugeiconsIcon
                icon={entry.icon}
                size={16}
                strokeWidth={1.5}
                className={cn(
                  "shrink-0",
                  isStaff ? "text-emerald-300" : "text-primary dark:text-emerald-300",
                )}
                aria-hidden="true"
              />
              <span>{entry.title}</span>
            </span>
            <p
              className={cn(
                "mt-1 text-xs leading-[1.4]",
                isStaff ? "text-emerald-100/75" : "text-muted-foreground",
              )}
            >
              {entry.detail}
            </p>
          </div>
          <RealPhoneThumb index={isStaff ? 0 : 1} />
        </a>
      </NavigationMenuLink>
    );
  }

  const isSoon = kind === "soon";
  return (
    <NavigationMenuLink
      asChild
      className="block h-full rounded-xl p-0 hover:bg-transparent focus:bg-transparent"
    >
      <a
        href={entry.href}
        className={cn(
          "group/tile flex h-full w-full flex-col items-stretch justify-between rounded-xl border p-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          isSoon
            ? "border-dashed border-border bg-muted/30 hover:border-primary/45 hover:bg-primary/[0.06] dark:border-white/[0.14] dark:bg-[#0c0e0d] dark:hover:border-emerald-400/35 dark:hover:bg-[#0e1913]"
            : "border-border/80 bg-muted/35 hover:border-primary/40 hover:bg-primary/[0.07] dark:border-white/[0.08] dark:bg-[#0f1210] dark:hover:border-emerald-400/30 dark:hover:bg-[#101c15]",
        )}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary transition-transform duration-200 motion-safe:group-hover/tile:-rotate-6 dark:bg-emerald-400/14 dark:text-emerald-300">
            <HugeiconsIcon icon={entry.icon} size={15} strokeWidth={1.5} aria-hidden="true" />
          </span>
          {isSoon && (
            <Badge
              variant="outline"
              className="h-5 rounded-full border-dashed px-2 text-[10px] font-normal text-muted-foreground dark:border-white/20"
            >
              Soon
            </Badge>
          )}
        </div>
        <div className="mt-1.5 w-full">
          <span className="block font-heading text-[13px] font-semibold text-foreground">
            {entry.title}
          </span>
          <span className="mt-0.5 block text-[11.5px] leading-[1.35] text-muted-foreground">
            {entry.detail}
          </span>
        </div>
      </a>
    </NavigationMenuLink>
  );
}

export function GeminiNav({ isSignedIn, primaryHref, signInHref }: NavProps) {
  const clickedMenu = useRef("");
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <header className="sticky top-0 z-40 h-0 px-3 sm:px-6">
      <div className="relative top-3 mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 rounded-2xl border border-border/80 bg-background/85 pr-2 pl-4 shadow-[0_14px_40px_-18px_rgba(0,0,0,0.45)] backdrop-blur-xl sm:pr-2.5 sm:pl-5 dark:border-white/[0.11] dark:bg-[#080a09]/82 dark:shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)]">
        <MarketingBrand />

        {/* Shared popover centered directly beneath the navigation menu */}
        <NavigationMenu
          onValueChange={(value) => {
            if (value !== clickedMenu.current) clickedMenu.current = "";
          }}
          className="hidden min-[900px]:flex [&>div:last-child]:inset-x-0 [&>div:last-child>*]:mt-4 [&>div:last-child>*]:max-h-[calc(100dvh-5.5rem)] [&>div:last-child>*]:shrink-0 [&>div:last-child>*]:overflow-y-auto [&>div:last-child>*]:rounded-2xl [&>div:last-child>*]:border [&>div:last-child>*]:border-border [&>div:last-child>*]:bg-popover/96 [&>div:last-child>*]:shadow-[0_32px_90px_-22px_rgba(0,0,0,0.85)] [&>div:last-child>*]:backdrop-blur-2xl dark:[&>div:last-child>*]:border-white/[0.12] dark:[&>div:last-child>*]:bg-[#0a0c0b]/96"
        >
          <NavigationMenuList className="gap-1">
            {menus.map((menu) => (
              <NavigationMenuItem key={menu.label} value={menu.label}>
                <NavigationMenuTrigger
                  className={cn(
                    "relative h-9 rounded-full bg-transparent px-3.5 text-sm font-medium text-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground focus:bg-transparent focus-visible:ring-2 dark:hover:bg-white/[0.07]",
                    "data-open:bg-primary/14 data-open:text-foreground data-open:hover:bg-primary/14 data-open:focus:bg-primary/14 dark:data-open:bg-emerald-400/15 [&>svg]:stroke-[1.5]",
                    "data-open:z-[51] data-open:after:absolute data-open:after:inset-x-0 data-open:after:top-full data-open:after:h-5",
                  )}
                  onClick={(event) => {
                    if (event.detail === 0) return;
                    if (
                      event.currentTarget.getAttribute("aria-expanded") === "true" &&
                      clickedMenu.current !== menu.label
                    ) {
                      event.preventDefault();
                    }
                    clickedMenu.current = menu.label;
                  }}
                >
                  {menu.label}
                </NavigationMenuTrigger>

                {/* Fixed viewport size across every tab so the shared panel slides without resizing */}
                <NavigationMenuContent className="motion-safe:duration-300 motion-safe:data-[motion=from-end]:slide-in-from-right-16 motion-safe:data-[motion=from-start]:slide-in-from-left-16 motion-safe:data-[motion=to-end]:slide-out-to-right-16 motion-safe:data-[motion=to-start]:slide-out-to-left-16 md:h-[17.5rem] md:w-[44rem] md:p-2.5">
                  <ul
                    className={cn(
                      "grid h-full gap-2",
                      menu.kind === "mobile" ? "grid-cols-2" : "grid-cols-3 grid-rows-2",
                    )}
                  >
                    {menu.items.map((entry, index) => (
                      <li key={entry.title} className="min-h-0">
                        <MenuTile entry={entry} kind={menu.kind} index={index} />
                      </li>
                    ))}
                  </ul>
                </NavigationMenuContent>
              </NavigationMenuItem>
            ))}

            <NavigationMenuItem>
              <NavigationMenuLink
                asChild
                className="h-9 justify-center rounded-full px-3.5 text-sm font-medium text-foreground/80 hover:bg-muted/60 hover:text-foreground dark:hover:bg-white/[0.07]"
              >
                <a href="/pricing">Pricing</a>
              </NavigationMenuLink>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <div className="flex items-center gap-1.5">
          {!isSignedIn && (
            <Button asChild variant="ghost" className="hidden rounded-full px-3.5 sm:inline-flex">
              <a href={signInHref}>Sign in</a>
            </Button>
          )}

          <Button asChild className="group/cta h-9 gap-1.5 rounded-full px-4">
            <a href={primaryHref}>
              <span>{primaryLabel}</span>
              <HugeiconsIcon
                icon={ArrowRight01Icon}
                size={15}
                strokeWidth={1.5}
                className="transition-transform motion-safe:group-hover/cta:translate-x-0.5"
                aria-hidden="true"
              />
            </a>
          </Button>

          <FloatingSheet>
            <FloatingSheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-full min-[900px]:hidden"
                aria-label="Open menu"
              >
                <HugeiconsIcon icon={Menu01Icon} size={19} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </FloatingSheetTrigger>
            <FloatingSheetContent className="overflow-y-auto">
              <FloatingSheetHeader>
                <FloatingSheetTitle>Edra</FloatingSheetTitle>
              </FloatingSheetHeader>
              <nav aria-label="Main navigation" className="flex flex-col gap-6 px-4 pb-8">
                {menus.map((menu) => (
                  <div key={menu.label} className="space-y-2">
                    <p className="px-2 text-xs font-medium text-muted-foreground">{menu.label}</p>
                    <ul className="space-y-1">
                      {menu.items.map((entry) => (
                        <li key={entry.title}>
                          <FloatingSheetClose asChild>
                            <a
                              href={entry.href}
                              className="flex items-center gap-3 rounded-lg p-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              <HugeiconsIcon
                                icon={entry.icon}
                                size={18}
                                strokeWidth={1.5}
                                className="shrink-0 text-primary dark:text-emerald-300"
                                aria-hidden="true"
                              />
                              <span>{entry.title}</span>
                            </a>
                          </FloatingSheetClose>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="space-y-1 border-t border-border pt-4">
                  <FloatingSheetClose asChild>
                    <a
                      href="/pricing"
                      className="block rounded-lg p-2 text-sm font-medium text-foreground hover:bg-muted"
                    >
                      Pricing
                    </a>
                  </FloatingSheetClose>
                  {!isSignedIn && (
                    <FloatingSheetClose asChild>
                      <a
                        href={signInHref}
                        className="block rounded-lg p-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        Sign in
                      </a>
                    </FloatingSheetClose>
                  )}
                </div>
              </nav>
            </FloatingSheetContent>
          </FloatingSheet>
        </div>
      </div>
    </header>
  );
}
