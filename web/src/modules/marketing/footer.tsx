import { MarketingBrand } from "./brand";

const links = [
  { label: "A week in Edra", href: "/#week" },
  { label: "Apps", href: "/#apps" },
  { label: "Soon", href: "/#soon" },
  { label: "Questions", href: "/#questions" },
  { label: "Pricing", href: "/pricing" },
  { label: "Delete account", href: "/delete-account" },
];

export function MarketingFooter({ isSignedIn, signInHref }: { isSignedIn: boolean; signInHref: string }) {
  return (
    <footer className="border-t border-(--rule) pb-12">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-12 sm:flex-row sm:items-start sm:justify-between sm:px-8">
        <div className="space-y-3">
          <MarketingBrand />
          <p className="text-sm text-(--ink-soft)">© {new Date().getUTCFullYear()} Edra</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-12 gap-y-3 text-sm text-(--ink-soft) sm:grid-cols-3">
          {[...links, ...(isSignedIn ? [] : [{ label: "Sign in", href: signInHref }])].map(link => (
            <a key={link.label} href={link.href} className="hover:text-(--ink)">{link.label}</a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
