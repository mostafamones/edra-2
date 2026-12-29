import { lazy, Suspense, useEffect, useState } from "react";
import { usePathname } from "@/lib/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useAuth } from "@/modules/auth";
import { useStudentSearchIndex } from "@/modules/students/sidebar";
import { commandShortcut, slashOpensSearch } from "./types";
import type { SearchDialogMode } from "./dialog";

const loadDialog = () => import("./dialog");
const SearchDialog = lazy(() => loadDialog().then(m => ({ default: m.SearchDialog })));

type Props = { platform: "staff" | "student"; academies?: { name: string; slug: string; participationType?: string | null }[]; className?: string };
export function SearchMenu(props: Props) {
  const { user, activeAcademy, loading } = useAuth();
  const pathname = usePathname();
  const candidate = pathname.split("/")[1];
  const slug = props.platform === "staff" ? activeAcademy?.slug : props.academies?.find(item => item.slug === candidate)?.slug;
  return <Menu key={`${user?.id}:${props.platform}:${activeAcademy?.id}:${activeAcademy?.role}:${slug}:${pathname}`} {...props} slug={slug} disabled={loading || !user} />;
}

const SEARCH: SearchDialogMode = { kind: "search" };

function Menu({ platform, academies = [], slug, disabled, className }: Props & { slug?: string; disabled: boolean }) {
  const { user, activeAcademy } = useAuth();
  const [open, setOpenState] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<SearchDialogMode>(SEARCH);
  const [busy, setBusy] = useState(false);
  const [warm, setWarm] = useState(false);

  function setOpen(next: boolean | ((value: boolean) => boolean)) {
    setOpenState(prev => {
      const value = typeof next === "function" ? next(prev) : next;
      if (value) setEverOpened(true);
      return value;
    });
  }

  // Warm the student index once the page has settled, without waiting for the menu to open.
  useEffect(() => {
    const timer = setTimeout(() => setWarm(true), 300);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (disabled) return;
      if (commandShortcut(event)) {
        event.preventDefault();
        if (!busy) { void loadDialog(); setOpen(value => !value); setSearch(""); setMode(SEARCH); }
      } else if (slashOpensSearch(event, event.target)) {
        event.preventDefault();
        void loadDialog();
        setSearch("/"); setMode(SEARCH); setOpen(true);
      }
    }
    window.addEventListener("keydown", shortcut, true); return () => window.removeEventListener("keydown", shortcut, true);
  }, [disabled, busy]);

  const staffAcademy = platform === "staff" && activeAcademy && slug === activeAcademy.slug ? activeAcademy : null;
  const index = useStudentSearchIndex(staffAcademy && user && (warm || open) ? { academyId: staffAcademy.id, userId: user.id, role: staffAcademy.role } : null);
  const prefetch = () => { void loadDialog(); };

  return <>
    <Button type="button" variant="outline" size="sm" aria-label="Search and commands" disabled={disabled}
      onMouseEnter={prefetch} onFocus={prefetch} onClick={() => { void loadDialog(); setOpen(true); }}
      className={`min-w-0 flex-1 justify-start pr-1.75 text-muted-foreground ${className ?? ""}`}>
      <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} className="size-4 shrink-0" />
      <span className="truncate font-normal">Search</span>
      <KbdGroup className="ml-auto">
        <Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Command K or Control K">⌘ K</Kbd>
        <Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Slash">/</Kbd>
      </KbdGroup>
    </Button>
    {everOpened && (
      <Suspense fallback={null}>
        <SearchDialog
          platform={platform} academies={academies} slug={slug} disabled={disabled} index={index}
          open={open} setOpen={setOpen} search={search} setSearch={setSearch}
          mode={mode} setMode={setMode} busy={busy} setBusy={setBusy}
        />
      </Suspense>
    )}
  </>;
}
