import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { manageSection, settingsEntryPath, settingsManagePath } from "@/lib/routing";

/**
 * A `/{slug}/manage/…` address loaded directly, such as a reload or a shared link. The academy layout already shows
 * the section; this puts Home under it while the address bar keeps the settings address.
 */
export function SettingsEntry() {
  const router = useRouter();
  useEffect(() => {
    const entry = manageSection(new URL(router.latestLocation.publicHref, "http://localhost").pathname);
    if (!entry) return;
    void router.navigate({ href: settingsEntryPath(entry.slug, entry.section), mask: { href: settingsManagePath(entry.slug, entry.section), unmaskOnReload: true }, replace: true } as never);
  }, [router]);
  return null;
}
