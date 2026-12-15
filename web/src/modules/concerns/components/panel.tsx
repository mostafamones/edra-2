import { cn } from "@/lib/utils";
import { Activity, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircleIcon, ArrowLeft01Icon, Cancel01Icon, Message01Icon, PlusSignIcon, SquareUnlock02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { FloatingSheet, FloatingSheetContent, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { browserScopeGeneration } from "@/lib/browser-scope";
import { DirectMessageContext } from "@/components/shared/direct-message";
import { useAuth } from "@/modules/auth";
import { isAcademyManager } from "@/modules/academies";
import type { ConcernTarget } from "../contracts";
import type { ConcernDetail, ConcernInboxPage } from "../validation";
import type { InfiniteData } from "@tanstack/react-query";
import { concernKeys, forgetConcern, forgetConcernScope, isConcernDenied, loadConcernDetail, primeConcernThread, useConcernUnread, type ConcernEverywhere, type ConcernScope } from "../queries";
import { useConcernInboxLive } from "../live";
import { ConcernConversation, type ConcernJump } from "./conversation";
import { CreateConcern, type ConcernDraft, type ConcernPerson } from "./create";
import { ConcernFeedback } from "./feedback";
import { ConcernIconButton } from "./icon-button";
import { ConcernInbox } from "./inbox";
import { useConcernFence } from "./use-fence";
import { RecoverConcern } from "./recover";
import { ConcernChatSkeleton } from "./skeleton";
import { concernName, ConcernTitle } from "./title";

export type OpenConcernResult = "opened" | "different_academy" | "unavailable" | "superseded";
type PanelContext = {
  openConcern: (target: ConcernTarget) => Promise<OpenConcernResult>;
  startDirect: (person: ConcernPerson) => void;
  /** Opens a new concern at its first message; managers only, like the panel's New concern. */
  startConcern?: (draft: ConcernDraft) => void;
};
const Context = createContext<PanelContext | null>(null);

/** Notification adapters can route academies first, then call this access-rechecking entry point. */
export function useConcernPanel() { return useContext(Context); }

type LauncherContext = { open: boolean; setOpen: (value: boolean) => void; unread: ReturnType<typeof useConcernUnread>; launcher: RefObject<HTMLButtonElement | null> };
const Launcher = createContext<LauncherContext | null>(null);

// Views slide in from the side they are navigated toward; showing a hidden view restarts the animation.
const SLOW_MS = 300;
const FADE = "animate-in fade-in-0 duration-200 motion-reduce:animate-none";
const FORWARD = "animate-in fade-in-0 slide-in-from-end-4 duration-200 ease-out motion-reduce:animate-none";
const BACK = "animate-in fade-in-0 slide-in-from-start-4 duration-200 ease-out motion-reduce:animate-none";

/** The header button that opens the panel; renders nothing outside an academy panel. */
export function ConcernLauncher() {
  const state = useContext(Launcher);
  if (!state) return null;
  const { open, setOpen, unread, launcher } = state;
  return <TooltipProvider delayDuration={350}><Tooltip><TooltipTrigger asChild>
    <Button ref={launcher} variant="outline" size="icon" className="relative" aria-label="Open concerns" aria-expanded={open} onClick={() => setOpen(true)}>
      <HugeiconsIcon icon={Message01Icon} strokeWidth={1.5} aria-hidden="true" />
      {unread.data && unread.data.messages > 0 && <Badge className="absolute -end-1 -top-1 h-4 min-w-4 px-1 text-[10px] tabular-nums ring-2 ring-background" aria-label={`${unread.data.messages} unread messages`}>{unread.data.messages > 99 ? "99+" : unread.data.messages}</Badge>}
      {unread.isError && <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} className="absolute -end-1 -top-1 size-4 rounded-full bg-background text-destructive" aria-label="Unread count unavailable" />}
    </Button>
  </TooltipTrigger><TooltipContent>Concerns</TooltipContent></Tooltip></TooltipProvider>;
}

/** Mount once in the persistent academy layout, inside auth and the shared QueryClient. */
export function ConcernPanelProvider({ children }: { children: ReactNode }) {
  const { activeAcademy, academies, user } = useAuth();
  const ids = academies.map((academy) => academy.id).join(",");
  const academyIds = useMemo(() => ids ? ids.split(",") : [], [ids]);
  if (!activeAcademy || !user) return children;
  return <ScopedConcernPanel key={`${activeAcademy.id}:${user.id}:${browserScopeGeneration()}`} academyId={activeAcademy.id} academyIds={academyIds} userId={user.id} manager={isAcademyManager(activeAcademy.role)} owner={activeAcademy.role === "owner"}>{children}</ScopedConcernPanel>;
}

/** Keeps one academy's inbox channel joined. */
function InboxLive({ scope }: { scope: ConcernScope }) { useConcernInboxLive(scope); return null; }

/**
 * The inbox spans every academy the caller belongs to; each chat opens in its own academy. The
 * active academy (`academyId`) is where new chats start. `manager`/`owner` only choose which entry
 * points to show; the database decides every command.
 */
function ScopedConcernPanel({ academyId, academyIds, userId, manager, owner, children }: ConcernScope & { academyIds: string[]; manager: boolean; owner: boolean; children: ReactNode }) {
  const scope = useMemo(() => ({ academyId, userId }), [academyId, userId]);
  // The active academy is always included, even before the academy list loads.
  const all = useMemo<ConcernEverywhere>(() => ({ userId, academyIds: academyIds.includes(academyId) ? academyIds : [academyId, ...academyIds] }), [academyId, academyIds, userId]);
  const scopes = useMemo(() => all.academyIds.map((id) => ({ academyId: id, userId })), [all, userId]);
  const client = useQueryClient();
  const current = useConcernFence();
  const unread = useConcernUnread(all);
  const [open, setOpenState] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const setOpen = useCallback((value: boolean) => { setEverOpened(true); setOpenState(value); }, []);
  const [view, setView] = useState<"list" | "create" | "recover" | "chat" | "loading" | "error">("list");
  const [section, setSection] = useState<"messages" | "settings">("messages");
  const [inboxVersion, setInboxVersion] = useState(0);
  const [keyboard, setKeyboard] = useState<{ id: number; search: boolean } | null>(null);
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ value: ConcernDraft; id: number } | null>(null);
  // The chat a draft just turned into: it replaces the draft in place, without a transition.
  const [created, setCreated] = useState<string | null>(null);
  // The chat being opened, named from the loaded inbox so its title is right before its detail arrives.
  const [opening, setOpening] = useState<{ id: string; title: string } | null>(null);
  // The person a private chat is being started with; null for a new group concern.
  const [direct, setDirect] = useState<ConcernPerson | null>(null);
  // The concern an Owner was just denied, offered for explicit recovery.
  const [deniedId, setDeniedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ id: string; academyId: string; title: string; target: ConcernJump | null } | null>(null);
  const selectedScope = useMemo(() => selected ? { academyId: selected.academyId, userId } : scope, [selected, scope, userId]);
  const [failure, setFailure] = useState<string | null>(null);
  const activation = useRef(0);
  const launcher = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [toolbar, setToolbar] = useState<HTMLSpanElement | null>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented || event.repeat) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="dialog"]:not([data-concern-panel])')) return;
      const search = event.key === "/" && open && target instanceof Node && content.current?.contains(target);
      if (!search && event.key.toLowerCase() !== "c") return;
      event.preventDefault();
      if (!search && open) { setOpen(false); return; }
      activation.current += 1;
      setView("list");
      if (!search) setInboxVersion(value => value + 1);
      setKeyboard(previous => ({ id: (previous?.id ?? 0) + 1, search: !!search }));
      setOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);
  useEffect(() => () => { void forgetConcernScope(client, scope); }, [client, scope]);
  useLayoutEffect(() => {
    if (!open) return;
    if ((view === "list" && !keyboard) || view === "create" || view === "recover") content.current?.querySelector<HTMLInputElement>("input")?.focus();
    else if (view === "loading") content.current?.querySelector<HTMLButtonElement>("header button")?.focus();
  }, [open, view, keyboard]);
  const selectedId = useRef<string | null>(null);
  useEffect(() => { selectedId.current = selected?.id ?? null; }, [selected]);
  const denied = useCallback(() => {
    if (!current()) return;
    activation.current += 1; setDeniedId(selectedId.current); setSelected(null); setView("error"); setFailure("You no longer have access to this concern.");
  }, [current]);
  /** Every chat in the loaded inbox pages, active academy and cross-academy alike. */
  const inboxEntries = useCallback(() => [[...concernKeys.scope(scope), "inbox"], [...concernKeys.everywhere(userId), "inbox"]]
    .flatMap((queryKey) => client.getQueriesData<InfiniteData<ConcernInboxPage>>({ queryKey }))
    .flatMap(([, data]) => data?.pages ?? []).flatMap((page) => page.concerns), [client, scope, userId]);
  const activate = useCallback(async (target: ConcernTarget, seq?: number | null, primed = false): Promise<OpenConcernResult> => {
    if (!all.academyIds.includes(target.academyId)) return "different_academy";
    const request = ++activation.current;
    const at = { academyId: target.academyId, userId };
    // Just created and preloaded: show it straight away, as if it had always been there.
    const ready = primed ? client.getQueryData<ConcernDetail>(concernKeys.detail(at, target.concernId)) : undefined;
    if (ready) { setOpen(true); setFailure(null); setDeniedId(null); setSelected({ id: target.concernId, academyId: target.academyId, title: concernName(ready, userId), target: null }); setSection("messages"); setView("chat"); return "opened"; }
    setOpen(true); setFailure(null); setDeniedId(null);
    const known = inboxEntries().find((entry) => entry.id === target.concernId);
    setOpening({ id: target.concernId, title: known ? concernName(known, userId) : "Concern" });
    // Stay on the current view while the detail loads; only a slow load shows the skeleton.
    const slow = setTimeout(() => { if (current() && request === activation.current) { setSelected(null); setView("loading"); } }, SLOW_MS);
    try {
      const detail = await client.fetchQuery({ queryKey: concernKeys.detail(at, target.concernId), queryFn: () => loadConcernDetail(at, target.concernId), staleTime: 0, retry: false });
      // Access confirmed: load the messages too, so the chat opens complete (it loads them itself if this fails).
      if (!target.messageId) await primeConcernThread(client, at, target.concernId).catch(() => undefined);
      if (!current() || request !== activation.current) return "superseded";
      setSelected({ id: target.concernId, academyId: target.academyId, title: concernName(detail, userId), target: target.messageId ? { messageId: target.messageId, seq } : null }); setSection("messages"); setView("chat");
      return "opened";
    } catch (error) {
      if (!current() || request !== activation.current) return "superseded";
      if (isConcernDenied(error)) await forgetConcern(client, at, target.concernId);
      if (!current() || request !== activation.current) return "superseded";
      // Recovery is offered only in the active academy, where the Owner role was checked.
      if (isConcernDenied(error) && target.academyId === academyId) setDeniedId(target.concernId);
      setFailure(isConcernDenied(error) ? "You no longer have access to this concern." : "Could not open concern. Return to the list and try again."); setView("error");
      return "unavailable";
    } finally { clearTimeout(slow); }
  }, [academyId, all, client, current, inboxEntries, setOpen, userId]);
  /** Opens the existing private chat with this person when one is loaded; otherwise a draft (the server still finds an unloaded one on send). */
  const startDirect = useCallback((person: ConcernPerson) => {
    const existing = inboxEntries().find((entry) => entry.direct && entry.participants.some((participant) => participant.userId === person.userId));
    if (existing) { void activate({ academyId: existing.academyId, concernId: existing.id }); return; }
    activation.current += 1; setOpen(true); setFailure(null); setDeniedId(null); setCreated(null); setDirect(person); setDraft(null); setView("create");
  }, [activate, inboxEntries, setOpen]);
  const context = useMemo(() => ({
    openConcern: (target: ConcernTarget) => activate(target),
    startDirect,
    ...(manager ? { startConcern: (value: ConcernDraft) => { activation.current += 1; setDirect(null); setDraft(current => ({ value, id: (current?.id ?? 0) + 1 })); setFailure(null); setView("create"); setOpen(true); } } : {}),
  }), [activate, manager, setOpen, startDirect]);
  const directMessage = useMemo(() => ({ userId, startDirect }), [userId, startDirect]);
  const inSettings = view === "chat" && section === "settings";
  const back = () => {
    if (inSettings) { setSection("messages"); return; }
    activation.current += 1; setView("list"); setFailure(null); setDeniedId(null); setDirect(null); setDraft(null); setCreated(null);
  };
  const title = view === "create" ? draftTitle ?? "New concern" : view === "recover" ? "Recover concern" : view === "chat" ? selected?.title ?? "Concern" : view === "loading" ? opening?.title ?? "Concern" : "Concerns";
  return <Context.Provider value={context}><DirectMessageContext.Provider value={directMessage}>{scopes.map((each) => <InboxLive key={each.academyId} scope={each} />)}<Launcher.Provider value={{ open, setOpen: value => { setKeyboard(null); setOpen(value); }, unread, launcher }}>{children}</Launcher.Provider><TooltipProvider delayDuration={350}>
    {(open || everOpened) && <Activity mode={open ? "visible" : "hidden"}>
    <FloatingSheet open onOpenChange={setOpen}>
      <FloatingSheetContent ref={content} data-concern-panel="" aria-modal aria-describedby={undefined} showCloseButton={false} className="w-xl max-w-[calc(100vw-2rem)] gap-0"
        onOpenAutoFocus={(event) => { event.preventDefault(); if (view === "list" && keyboard) return; const input = (view === "chat" ? content.current?.querySelector<HTMLElement>("[contenteditable=true]") : null) ?? content.current?.querySelector<HTMLElement>("input:not([disabled]),textarea:not([disabled])") ?? content.current?.querySelector<HTMLElement>("button"); input?.focus(); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); launcher.current?.focus(); }}
        onEscapeKeyDown={(event) => { if (event.target instanceof Element && event.target.closest("[data-concern-title-edit]")) event.preventDefault(); }}>
        <header className={cn("flex shrink-0 items-center gap-2 p-3", view === "chat" && "gap-0", view === "chat" && !inSettings && "pb-1")}>
          {view !== "list" && <ConcernIconButton label={inSettings ? "Back to chat" : "Back to concerns"} icon={ArrowLeft01Icon} onClick={back} />}
          <div key={view === "chat" && selected && selected.id !== created ? selected.id : view === "chat" ? "create" : view === "loading" ? opening?.id : view} className={cn("flex min-w-0 flex-1 items-center", inSettings && "ps-2", FADE)}>
            {view === "chat" && selected ? <ConcernTitle key={`${selected.id}-${section}`} inSettings={inSettings} onSettings={() => setSection("settings")} scope={selectedScope} concernId={selected.id} fallback={selected.title} active={open} onDenied={denied} />
              : <div className={cn("flex min-w-0 flex-1 items-center gap-2", view === "list" && "ps-1")}>
                <FloatingSheetTitle className="min-w-0 truncate text-base font-semibold" title={title} dir="auto">{title}</FloatingSheetTitle>
                {view === "list" && <><Kbd>C</Kbd><Badge variant="secondary" className="text-[11px]">BETA</Badge></>}
              </div>}
          </div>
          {view === "list" && owner && <ConcernIconButton label="Recover concern" icon={SquareUnlock02Icon} onClick={() => setView("recover")} />}
          {view === "list" && manager && <ConcernIconButton label="New concern" icon={PlusSignIcon} onClick={() => { setDirect(null); setDraft(null); setView("create"); }} />}
          <span ref={setToolbar} className={view === "chat" ? "flex shrink-0 items-center gap-1" : "hidden"} />
          <ConcernIconButton className={view === "chat" && !inSettings ? "ms-0.5" : undefined} label="Close concerns" icon={Cancel01Icon} onClick={() => setOpen(false)} />
        </header>
        <div hidden={view !== "list"} className={view === "list" ? cn("flex min-h-0 flex-1 flex-col", BACK) : "hidden"}>
          {unread.isError && <ConcernFeedback retry={() => void unread.refetch()}>Could not load unread count</ConcernFeedback>}
          <ConcernInbox key={inboxVersion} keyboard={keyboard} scope={scope} all={all} active={open && view === "list"} onPerson={startDirect} onSelect={(hit) => { void activate({ academyId: hit.academyId, concernId: hit.concernId, ...(hit.messageId ? { messageId: hit.messageId } : {}) }, hit.seq); }} />
        </div>
        {view === "loading" && <ConcernChatSkeleton className={FORWARD} />}
        {view === "error" && <ConcernFeedback>{failure}</ConcernFeedback>}
        {view === "error" && owner && deniedId && <RecoverConcern key={deniedId} scope={scope} initialId={deniedId} onRecovered={(id) => { void activate({ academyId, concernId: id }); }} />}
        {view === "recover" && owner && <div className={cn("flex min-h-0 flex-1 flex-col", FORWARD)}><RecoverConcern scope={scope} onRecovered={(id) => { void activate({ academyId, concernId: id }); }} /></div>}
        {view === "create" && (manager || direct) && <div key={direct?.userId ?? `group:${draft?.id ?? 0}`} className={cn("flex min-h-0 flex-1 flex-col", FORWARD)}><CreateConcern scope={scope} isCurrent={current} onTitle={setDraftTitle} direct={direct ?? undefined} draft={draft?.value}
          onCreated={(id, at) => { setDirect(null); setDraft(null); setCreated(id); void activate({ academyId: at ?? academyId, concernId: id }, null, true); }} /></div>}
        {selected && <div key={selected.id} className={view === "chat" ? cn("flex min-h-0 flex-1 flex-col", selected.id !== created && FORWARD) : "hidden"}><ConcernConversation key={selected.id} scope={selectedScope} concernId={selected.id} active={open && view === "chat"} target={selected.target} section={section} setSection={setSection} onDenied={denied} toolbar={toolbar} /></div>}
      </FloatingSheetContent>
    </FloatingSheet>
    </Activity>}
  </TooltipProvider></DirectMessageContext.Provider></Context.Provider>;
}
