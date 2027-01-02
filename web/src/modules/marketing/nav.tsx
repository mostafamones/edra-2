import { useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Menu01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { FloatingSheet, FloatingSheetClose, FloatingSheetContent, FloatingSheetHeader, FloatingSheetTitle, FloatingSheetTrigger } from "@/components/ui/floating-sheet";
import {
  NavigationMenu, NavigationMenuContent, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import { cn } from "@/lib/utils";
import { MarketingBrand } from "./brand";
import { features, future, mobile, type Entry } from "./catalog";

export type NavProps = { isSignedIn: boolean; primaryHref: string; signInHref: string };

const menus = [
  { label: "Features", items: features, layout: "grid-cols-3 grid-rows-2" },
  { label: "Mobile", items: mobile, layout: "grid-cols-2" },
  { label: "Soon", items: future, layout: "grid-cols-3 grid-rows-2" },
] as const;

const screens: Record<string, { src: string; alt: string }> = {
  [mobile[0].title]: { src: "/marketing/shots/app-staff.webp", alt: "Edra for staff home screen" },
  [mobile[1].title]: { src: "/marketing/shots/app-student.webp", alt: "Edra Student home screen" },
};

/** A menu entry, written like a line in the book. App entries show the top of the real app screen in a phone. */
function Line({ entry, soon }: { entry: Entry; soon: boolean }) {
  const screen = screens[entry.title];
  return (
    <NavigationMenuLink asChild className="block h-full rounded-md p-0 hover:bg-transparent focus:bg-transparent">
      <a href={entry.href} className={cn("group/line relative flex h-full flex-col items-stretch gap-1 overflow-hidden text-left rounded-md px-3 pt-2.5 pb-3 transition-colors hover:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-(--tick)", screen && "px-4 pt-3.5 pb-0")}>
        <span className={cn("flex items-center justify-start gap-2 text-[13px] font-semibold text-(--ink)", soon && "text-(--ink-soft)")}>
          <HugeiconsIcon icon={entry.icon} size={17} strokeWidth={1.5} className={soon ? "text-(--pencil)" : "text-(--tick)"} aria-hidden="true" />
          <span className={cn(soon && "underline decoration-(--pencil) decoration-dashed underline-offset-4")}>{entry.title}</span>
        </span>
        <span className="text-xs leading-[1.45] text-(--ink-soft)">{entry.detail}</span>
        {screen && (
          <span className="mx-auto mt-auto block w-44 translate-y-4 overflow-hidden rounded-t-[1.4rem] bg-black p-1.5 pb-0 ring-1 ring-white/12 shadow-[0_-20px_40px_-24px_rgb(74_222_128/0.35)] transition-transform duration-300 motion-safe:group-hover/line:translate-y-1.5">
            <img src={screen.src} alt={screen.alt} width={1206} height={2622} className="block h-36 w-full rounded-t-[1.1rem] object-cover object-top" />
          </span>
        )}
      </a>
    </NavigationMenuLink>
  );
}

/**
 * The page's own header. Features, Mobile and Soon share one panel under the bar: switching menus slides the next
 * one into the same sheet instead of opening another. The panel is a ruled page with the red margin rule.
 */
export function MarketingNav({ isSignedIn, primaryHref, signInHref, current }: NavProps & { current?: "pricing" }) {
  const clicked = useRef("");
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-(--rule) bg-(--paper)/80 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
        <MarketingBrand />

        <NavigationMenu
          onValueChange={value => { if (value !== clicked.current) clicked.current = ""; }}
          className={cn(
            "hidden min-[900px]:flex",
            // The shared panel: centred under the menu, one fixed size, drawn as a ruled sheet with a margin rule.
            "[&>div:last-child]:inset-x-0 [&>div:last-child>*]:mt-3 [&>div:last-child>*]:max-h-[calc(100dvh-5rem)] [&>div:last-child>*]:shrink-0 [&>div:last-child>*]:overflow-y-auto",
            "[&>div:last-child>*]:rounded-lg [&>div:last-child>*]:bg-[#0d0d0d] [&>div:last-child>*]:ring-white/10 [&>div:last-child>*]:shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9)]",
            "[&>div:last-child>*]:bg-[linear-gradient(to_right,transparent_1.6rem,rgb(240_112_95/0.45)_1.6rem,rgb(240_112_95/0.45)_calc(1.6rem+1px),transparent_calc(1.6rem+1px)),repeating-linear-gradient(to_bottom,transparent_0_calc(1.5rem-1px),rgb(255_255_255/0.04)_calc(1.5rem-1px)_1.5rem)]",
          )}
        >
          <NavigationMenuList className="gap-1">
            {menus.map(menu => (
              <NavigationMenuItem key={menu.label} value={menu.label}>
                <NavigationMenuTrigger
                  className={cn(
                    "relative h-9 rounded-full bg-transparent px-3.5 text-(--ink-soft) hover:bg-transparent hover:text-(--ink) focus:bg-transparent focus-visible:ring-2 focus-visible:ring-(--tick) [&>svg]:stroke-[1.5]",
                    "data-open:bg-transparent data-open:text-(--ink) data-open:hover:bg-transparent data-open:focus:bg-transparent",
                    // A red-pen underline marks the open menu; the invisible strip keeps hover alive on the way to the panel.
                    "after:absolute after:inset-x-3.5 after:bottom-1 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-(--margin) after:transition-transform data-open:after:scale-x-100",
                    "before:absolute before:inset-x-0 before:top-full before:h-4 before:content-['']",
                  )}
                  onClick={event => {
                    if (event.detail === 0) return;
                    if (event.currentTarget.getAttribute("aria-expanded") === "true" && clicked.current !== menu.label) event.preventDefault();
                    clicked.current = menu.label;
                  }}
                >
                  {menu.label}
                </NavigationMenuTrigger>
                {/* Every menu has the same size, so the shared panel never resizes while menus slide through it. */}
                <NavigationMenuContent className="motion-safe:duration-300 motion-safe:data-[motion=from-end]:slide-in-from-right-16 motion-safe:data-[motion=from-start]:slide-in-from-left-16 motion-safe:data-[motion=to-end]:slide-out-to-right-16 motion-safe:data-[motion=to-start]:slide-out-to-left-16 md:h-[15.5rem] md:w-[42rem] md:py-2 md:pr-2 md:pl-9">
                  <ul className={cn("grid h-full gap-1.5", menu.layout)}>
                    {menu.items.map(entry => <li key={entry.title}><Line entry={entry} soon={menu.label === "Soon"} /></li>)}
                  </ul>
                </NavigationMenuContent>
              </NavigationMenuItem>
            ))}
            <NavigationMenuItem>
              <NavigationMenuLink asChild className="h-9 justify-center rounded-full px-3.5 text-sm font-medium text-(--ink-soft) hover:bg-transparent hover:text-(--ink)">
                <a href="/pricing" aria-current={current === "pricing" ? "page" : undefined} className="relative aria-[current=page]:text-(--ink) aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-3.5 aria-[current=page]:after:bottom-1 aria-[current=page]:after:h-0.5 aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-(--margin)">Pricing</a>
              </NavigationMenuLink>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <div className="flex items-center gap-1">
          {!isSignedIn && <Button asChild variant="ghost" className="hidden rounded-full sm:inline-flex"><a href={signInHref}>Sign in</a></Button>}
          <Button asChild className="group/cta gap-1.5 rounded-full bg-(--ink) text-(--paper) hover:bg-(--ink)/90">
            <a href={primaryHref}>{primaryLabel}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-0.5" aria-hidden="true" /></a>
          </Button>
          <FloatingSheet>
            <FloatingSheetTrigger asChild>
              <Button variant="ghost" size="icon" className="rounded-full min-[900px]:hidden" aria-label="Menu"><HugeiconsIcon icon={Menu01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
            </FloatingSheetTrigger>
            <FloatingSheetContent className="overflow-y-auto">
              <FloatingSheetHeader><FloatingSheetTitle>Edra</FloatingSheetTitle></FloatingSheetHeader>
              <nav aria-label="Main navigation" className="flex flex-col gap-6 px-4 pb-8">
                {menus.map(menu => (
                  <div key={menu.label} className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">{menu.label}</p>
                    <ul className="space-y-1">{menu.items.map(entry => (
                      <li key={entry.title}><FloatingSheetClose asChild><a href={entry.href} className="flex items-center gap-3 rounded-lg p-2 text-sm hover:bg-muted">
                        <HugeiconsIcon icon={entry.icon} size={18} strokeWidth={1.5} className="text-primary dark:text-emerald-300" aria-hidden="true" />{entry.title}
                      </a></FloatingSheetClose></li>
                    ))}</ul>
                  </div>
                ))}
                <a href="/pricing" className="rounded-lg p-2 text-sm font-medium hover:bg-muted">Pricing</a>
                {!isSignedIn && <a href={signInHref} className="rounded-lg p-2 text-sm font-medium hover:bg-muted">Sign in</a>}
              </nav>
            </FloatingSheetContent>
          </FloatingSheet>
        </div>
      </div>
    </header>
  );
}
