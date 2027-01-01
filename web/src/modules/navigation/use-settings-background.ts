import { useEffect } from "react";
import { useRouter as useTanStackRouter } from "@tanstack/react-router";
import { usePathname, useSearchParams } from "@/lib/navigation";

/** The last page shown without Settings, by its history position, so closing can return to that entry. */
let background: { index: number; href: string } | null = null;

export function historyIndex(state: unknown) {
  return (state as { __TSR_index?: number }).__TSR_index ?? 0;
}

export function getSettingsBackground() {
  return background;
}

/** Remembers the page under Settings while no section is open. */
export function useRememberSettingsBackground(active: boolean) {
  const router = useTanStackRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const href = `${pathname}${search ? `?${search}` : ""}`;
  useEffect(() => {
    if (active) background = { index: historyIndex(router.state.location.state), href };
  }, [active, href, router]);
}
