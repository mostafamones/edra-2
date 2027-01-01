import { lazy, Suspense, useEffect, useState } from "react";
import { usePathname, useSettingsSection } from "@/lib/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import type { AssessmentListItem } from "@/modules/assessments";
import { useAuth } from "@/modules/auth";
import { useStudentSearchIndex } from "@/modules/students/sidebar";
import { commandShortcut, OPEN_SEARCH_EVENT, slashOpensSearch, slashOpensSettingsSearch } from "./types";

const loadDialog = () => import("./dialog");
const SearchDialog = lazy(() => loadDialog().then(m => ({ default: m.SearchDialog })));
const AssessmentSheet = lazy(() => import("@/modules/assessments/sheet").then(m => ({ default: m.AssessmentSheet })));

type Props = { platform: "staff" | "student"; academies?: { name: string; slug: string; participationType?: string | null }[]; className?: string };
export function SearchMenu(props: Props) {
  const { user, activeAcademy, loading } = useAuth();
  const pathname = usePathname();
  const candidate = pathname.split("/")[1];
  const slug = props.platform === "staff" ? activeAcademy?.slug : props.academies?.find(item => item.slug === candidate)?.slug;
  return <Menu key={`${user?.id}:${props.platform}:${activeAcademy?.id}:${activeAcademy?.role}:${slug}:${pathname}`} {...props} slug={slug} disabled={loading || !user} />;
}

function Menu({ platform, academies = [], slug, disabled, className }: Props & { slug?: string; disabled: boolean }) {
  const { user, activeAcademy } = useAuth();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [initialSearch, setInitialSearch] = useState("");
  const [openSeq, setOpenSeq] = useState(0);
  const [busy, setBusy] = useState(false);
  const [warm, setWarm] = useState(false);
  const [marking, setMarking] = useState<AssessmentListItem | null>(null);
  // Inside Settings the palette searches settings only: no slash commands, records or students.
  const settingsOpen = useSettingsSection() !== null;
  const settingsScope = platform === "staff" && settingsOpen;
  // Warm the student index once the page has settled, without waiting for the menu to open.
  useEffect(() => { const timer = setTimeout(() => setWarm(true), 300); return () => clearTimeout(timer); }, []);
  useEffect(() => {
    if (open || !closing) return;
    const timer = setTimeout(() => setClosing(false), 200);
    return () => clearTimeout(timer);
  }, [open, closing]);
  useEffect(() => {
    function openWith(next: string) { setInitialSearch(next); setOpenSeq(count => count + 1); setClosing(false); setOpen(true); }
    function shortcut(event: KeyboardEvent) {
      if (disabled) return;
      if (commandShortcut(event)) {
        event.preventDefault();
        if (!busy) {
          if (open) { setClosing(true); setOpen(false); }
          else openWith("");
        }
      } else if (settingsScope ? !open && slashOpensSettingsSearch(event, event.target) : slashOpensSearch(event, event.target)) {
        // Settings search has no slash commands, so "/" just opens it empty.
        event.preventDefault(); openWith(settingsScope ? "" : "/");
      }
    }
    function request() { if (!disabled && !busy) openWith(""); }
    window.addEventListener("keydown", shortcut, true); window.addEventListener(OPEN_SEARCH_EVENT, request);
    return () => { window.removeEventListener("keydown", shortcut, true); window.removeEventListener(OPEN_SEARCH_EVENT, request); };
  }, [disabled, busy, settingsScope, open]);

  const staffAcademy = platform === "staff" && activeAcademy && slug === activeAcademy.slug ? activeAcademy : null;
  const index = useStudentSearchIndex(staffAcademy && user && warm ? { academyId: staffAcademy.id, userId: user.id, role: staffAcademy.role } : null);

  return <><Button type="button" variant="outline" size="sm" aria-label="Search and commands" disabled={disabled} onMouseEnter={() => { void loadDialog(); }} onFocus={() => { void loadDialog(); }} onClick={() => { setInitialSearch(""); setOpenSeq(count => count + 1); setClosing(false); setOpen(true); }}
    className={`min-w-0 flex-1 justify-start pr-1.75 text-muted-foreground ${className ?? ""}`}>
    <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} className="size-4 shrink-0" /><span className="truncate font-normal">Search</span><KbdGroup className="ml-auto"><Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Command K or Control K">⌘ K</Kbd><Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Slash">/</Kbd></KbdGroup>
  </Button>{(open || closing) && <Suspense fallback={null}><SearchDialog key={openSeq} platform={platform} academies={academies} slug={slug} disabled={disabled} open={open} initialSearch={initialSearch} busy={busy} onBusyChange={setBusy} onOpenChange={value => { if (!busy) { if (value) { setClosing(false); setOpen(true); } else { setClosing(true); setOpen(false); } } }} onSettled={() => setClosing(false)} onMark={setMarking} index={index} staffAcademy={staffAcademy} settingsScope={settingsScope} /></Suspense>}{marking && staffAcademy && <Suspense fallback={null}><AssessmentSheet academy={staffAcademy} type={marking.type} id={marking.id} tab="mark" opener={null} onClose={() => setMarking(null)} /></Suspense>}</>;
}
