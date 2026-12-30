import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Menu01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { MarketingBrand } from "./brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  NavigationMenu, NavigationMenuContent, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import { FloatingSheet, FloatingSheetClose, FloatingSheetContent, FloatingSheetHeader, FloatingSheetTitle, FloatingSheetTrigger } from "@/components/ui/floating-sheet";
import { cn } from "@/lib/utils";
import { features, future, mobile, type Entry } from "./catalog";

const menus = [
  { label: "Features", items: features, columns: "grid-cols-3 grid-rows-2" },
  { label: "Mobile", items: mobile, columns: "grid-cols-2" },
  { label: "Soon", items: future, columns: "grid-cols-3 grid-rows-2" },
] as const;

export type NavProps = { isSignedIn: boolean; primaryHref: string; signInHref: string };

function AppPreview({ staff }: { staff: boolean }) {
  return (
    <div aria-hidden="true" className="mx-auto mt-auto w-52 translate-y-3 rounded-t-[22px] border-4 border-neutral-700 bg-neutral-950 px-3 pt-2 pb-4 text-xs text-white shadow-xl transition-transform duration-300 motion-safe:group-hover/entry:translate-y-1">
      <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-neutral-800" />
      <div className="mb-2 flex items-center justify-between font-semibold">
        {staff ? "Grade 10 Maths" : "My results"}
        <span className="text-[10px] text-emerald-300">{staff ? "Live" : "This term"}</span>
      </div>
      <div className="divide-y divide-white/10 rounded-xl bg-white/10 px-2.5">
        {(staff ? ["Mariam Hassan", "Adam Youssef"] : ["Algebra quiz", "Geometry"]).map((label, index) => (
          <div key={label} className="flex items-center justify-between py-2">
            {label}
            {staff ? <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={1.5} className="text-emerald-300" /> : <span className="text-emerald-300">{index ? "9/10" : "18/20"}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function EntryCard({ entry }: { entry: Entry }) {
  const app = mobile.includes(entry);
  return (
    <NavigationMenuLink asChild className="block h-full rounded-[12px] p-0 hover:bg-transparent focus:bg-transparent">
      <a href={entry.href} className="group/entry">
        <Card size="sm" className={cn("h-full gap-1.5 rounded-[12px] bg-foreground/[0.035] p-3 shadow-none transition-colors group-hover/entry:bg-primary/10 group-focus-visible/entry:ring-2 group-focus-visible/entry:ring-ring", app && "gap-2 px-5 pt-4 pb-0", entry === mobile[0] && "bg-emerald-500/10")}>
          <span className="flex items-center gap-2 text-[13px] font-semibold">
            <HugeiconsIcon icon={entry.icon} size={18} strokeWidth={1.5} className="shrink-0 text-primary dark:text-emerald-300" aria-hidden="true" />
            {entry.title}
          </span>
          <span className="text-xs leading-[1.4] text-muted-foreground">{entry.detail}</span>
          {app && <AppPreview staff={entry === mobile[0]} />}
        </Card>
      </a>
    </NavigationMenuLink>
  );
}

/** Public site header. Every menu opens in one shared, centred panel that slides between menus. */
export function MarketingNav({ isSignedIn, primaryHref, signInHref, pricing = false }: NavProps & { pricing?: boolean }) {
  const clickedMenu = useRef("");
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (pricing) return;
    const update = () => setScrolled(window.scrollY > 24);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [pricing]);

  const primaryLabel = isSignedIn ? "Go to app" : "Get started";
  return (
    <header className="sticky top-0 z-40 h-0 px-3 sm:px-6">
      <div className={cn(
        "relative top-3 mx-auto flex h-14 max-w-[68rem] items-center justify-between gap-2 rounded-full border border-white/30 bg-white/65 pr-2 pl-3 shadow-lg shadow-black/5 backdrop-blur-xl backdrop-saturate-150 sm:top-4 sm:h-16 sm:pr-4 sm:pl-5 dark:border-white/15 dark:bg-black/45 [&_button]:rounded-full [&_a[data-slot=button]]:rounded-full",
        "origin-top motion-safe:transition-[scale] motion-safe:duration-300 motion-safe:ease-out",
        !pricing && !scrolled && "scale-80 hover:scale-100 has-[:focus-visible]:scale-100 has-[[aria-expanded=true]]:scale-100",
      )}>
        <MarketingBrand />

        {/* The viewport wrapper spans the menu so the shared panel stays centred under it. */}
        <NavigationMenu onValueChange={value => { if (value !== clickedMenu.current) clickedMenu.current = ""; }} className="hidden min-[900px]:flex [&>div:last-child]:inset-x-0 [&>div:last-child>*]:mt-5 [&>div:last-child>*]:max-h-[calc(100dvh-6rem)] [&>div:last-child>*]:shrink-0 [&>div:last-child>*]:overflow-y-auto [&>div:last-child>*]:rounded-[20px] [&>div:last-child>*]:shadow-xl">
          <NavigationMenuList className="gap-1.5">
            {menus.map(menu => (
              <NavigationMenuItem key={menu.label} value={menu.label}>
                <NavigationMenuTrigger
                  className={cn(
                    "relative bg-transparent px-3.5 text-foreground/80 transition-colors hover:bg-transparent hover:text-foreground focus:bg-transparent focus-visible:ring-2",
                    "data-open:bg-foreground/10 data-open:text-foreground data-open:hover:bg-foreground/10 data-open:focus:bg-foreground/10 [&>svg]:stroke-[1.5]",
                    "data-open:z-[51] data-open:after:absolute data-open:after:inset-x-0 data-open:after:top-full data-open:after:h-5",
                  )}
                  onClick={event => {
                    if (event.detail === 0) return;
                    if (event.currentTarget.getAttribute("aria-expanded") === "true" && clickedMenu.current !== menu.label) {
                      event.preventDefault();
                    }
                    clickedMenu.current = menu.label;
                  }}
                >
                  {menu.label}
                </NavigationMenuTrigger>
                {/* One fixed size for every menu, so the shared panel never resizes. */}
                <NavigationMenuContent className="motion-safe:duration-300 motion-safe:data-[motion=from-end]:slide-in-from-right-16 motion-safe:data-[motion=from-start]:slide-in-from-left-16 motion-safe:data-[motion=to-end]:slide-out-to-right-16 motion-safe:data-[motion=to-start]:slide-out-to-left-16 md:h-[15rem] md:w-[40rem] md:p-2">
                  <ul className={cn("grid h-full gap-2", menu.columns)}>
                    {menu.items.map(entry => <li key={entry.title}><EntryCard entry={entry} /></li>)}
                  </ul>
                </NavigationMenuContent>
              </NavigationMenuItem>
            ))}
            <NavigationMenuItem>
              <NavigationMenuLink asChild active={pricing} className="h-9 justify-center rounded-full px-3.5 text-sm font-medium text-foreground/80 hover:bg-transparent hover:text-foreground data-[active=true]:bg-foreground/10 data-[active=true]:text-foreground">
                <a href="/pricing">Pricing</a>
              </NavigationMenuLink>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <div className="flex items-center gap-1 sm:gap-2">
          {!isSignedIn && <Button asChild variant="ghost" className="hidden sm:inline-flex"><a href={signInHref}>Sign in</a></Button>}
          <Button asChild className="group/cta gap-1.5">
            <a href={primaryHref}>{primaryLabel}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-0.5" aria-hidden="true" /></a>
          </Button>
          <FloatingSheet>
            <FloatingSheetTrigger asChild>
              <Button variant="ghost" size="icon" className="min-[900px]:hidden" aria-label="Menu"><HugeiconsIcon icon={Menu01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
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
