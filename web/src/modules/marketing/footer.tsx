import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUp01Icon } from "@hugeicons/core-free-icons";
import { MarketingBrand } from "./brand";
import { features, mobile } from "./catalog";
import type { NavProps } from "./nav";

export function MarketingFooter({ isSignedIn, primaryHref, signInHref }: NavProps) {
  const sections = [
    { title: "Features", links: features.slice(0, 4) },
    { title: "Mobile apps", links: mobile },
    { title: "Explore", links: [
      { title: "Pricing", href: "/pricing" },
      { title: "What’s next", href: "/#soon" },
      { title: "Questions", href: "/#questions" },
    ] },
  ];

  return (
    <footer className="border-t bg-muted/30">
      <div className="mx-auto max-w-[76rem] px-5 pt-14 sm:px-8 lg:px-10">
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-5 gap-y-10 pb-12 text-sm md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="flex flex-col items-start gap-5">
            <MarketingBrand />
            <a href={primaryHref} className="font-medium text-primary hover:underline dark:text-emerald-300">{isSignedIn ? "Go to app" : "Get started"}</a>
            {!isSignedIn && <a href={signInHref} className="text-muted-foreground hover:text-foreground">Sign in</a>}
          </div>
          {sections.map(section => (
            <div key={section.title}>
              <h2 className="font-semibold">{section.title}</h2>
              <ul className="mt-5 space-y-3 text-muted-foreground">
                {section.links.map(link => <li key={link.title}><a href={link.href} className="transition-colors hover:text-foreground">{link.title}</a></li>)}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex items-center justify-between border-t py-6 text-sm text-muted-foreground">
          <span>© {new Date().getUTCFullYear()} Edra</span>
          <a href="#top" className="flex items-center gap-2 hover:text-foreground">Back to top<HugeiconsIcon icon={ArrowUp01Icon} size={16} strokeWidth={1.5} aria-hidden="true" /></a>
        </div>
      </div>
    </footer>
  );
}
