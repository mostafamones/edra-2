// TEMPORARY dev-only landing variant switcher. Remove this file, the `variants/` folder and its use in
// `src/routes/index.tsx` before opening a pull request.
import { useSyncExternalStore } from "react";
import type { NavProps } from "../nav";
import { MarketingHome } from "../home";
import { ClaudeHome } from "./claude/home";
import { GeminiHome } from "./gemini/home";

const variants = [
  { id: "astra", label: "Astra", Page: MarketingHome },
  { id: "claude", label: "Claude", Page: ClaudeHome },
  { id: "gemini", label: "Gemini", Page: GeminiHome },
] as const;
type VariantId = (typeof variants)[number]["id"];

const storageKey = "edra-landing-variant";

function readVariant(): VariantId {
  let value = new URLSearchParams(window.location.search).get("v");
  try { value ??= localStorage.getItem(storageKey); } catch { /* storage unavailable */ }
  return variants.find(variant => variant.id === value)?.id ?? "astra";
}

export function LandingSwitcher(props: NavProps) {
  // The URL never changes without a reload here, so there is nothing to subscribe to.
  const active = useSyncExternalStore(() => () => {}, readVariant, () => "astra" as VariantId);

  function choose(id: VariantId) {
    const url = new URL(window.location.href);
    url.searchParams.set("v", id);
    try { localStorage.setItem(storageKey, id); } catch { /* storage unavailable */ }
    url.hash = "";
    // Full reload so each variant's scroll hooks, sticky effects and listeners start clean.
    window.location.assign(url.toString());
  }

  const { Page } = variants.find(variant => variant.id === active)!;
  return (
    <>
      <Page key={active} {...props} />
      <div className="fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 gap-1 rounded-full border border-white/20 bg-neutral-950/85 p-1 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
        <span className="px-2.5 py-1.5 text-white/50">Dev</span>
        {variants.map(variant => (
          <button key={variant.id} type="button" onClick={() => choose(variant.id)} aria-pressed={active === variant.id}
            className="rounded-full px-3 py-1.5 transition-colors hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-neutral-950">
            {variant.label}
          </button>
        ))}
      </div>
    </>
  );
}
