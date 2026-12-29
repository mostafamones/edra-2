import { cn } from "@/lib/utils";
import type { RefObject } from "react";
import { ArrowLeft01Icon, Cancel01Icon, PlusSignIcon, SquareUnlock02Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { FloatingSheet, FloatingSheetContent, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import type { ConcernTarget } from "../contracts";
import type { ConcernEverywhere, ConcernScope, useConcernUnread } from "../queries";
import { ConcernConversation, type ConcernJump } from "./conversation";
import { CreateConcern, type ConcernDraft, type ConcernPerson } from "./create";
import { ConcernFeedback } from "./feedback";
import { ConcernIconButton } from "./icon-button";
import { ConcernInbox } from "./inbox";
import { RecoverConcern } from "./recover";
import { ConcernChatSkeleton } from "./skeleton";
import { ConcernTitle } from "./title";

const FADE = "animate-in fade-in-0 duration-200 motion-reduce:animate-none";
const FORWARD = "animate-in fade-in-0 slide-in-from-end-4 duration-200 ease-out motion-reduce:animate-none";
const BACK = "animate-in fade-in-0 slide-in-from-start-4 duration-200 ease-out motion-reduce:animate-none";

export type ConcernPanelView = "list" | "create" | "recover" | "chat" | "loading" | "error";

export function ConcernPanelSheet({
  open, setOpen, view, setView, section, setSection, content, launcher,
  title, inSettings, back, academyId, scope, all, selectedScope, selected,
  opening, created, manager, owner, unread, inboxVersion, keyboard,
  failure, deniedId, direct, draft, toolbar, setToolbar, setDraftTitle,
  setDirect, setDraft, setCreated, current, startDirect, activate, denied,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
  view: ConcernPanelView;
  setView: (view: ConcernPanelView) => void;
  section: "messages" | "settings";
  setSection: (section: "messages" | "settings") => void;
  content: RefObject<HTMLDivElement | null>;
  launcher: RefObject<HTMLButtonElement | null>;
  title: string;
  inSettings: boolean;
  back: () => void;
  academyId: string;
  scope: ConcernScope;
  all: ConcernEverywhere;
  selectedScope: ConcernScope;
  selected: { id: string; academyId: string; title: string; target: ConcernJump | null } | null;
  opening: { id: string; title: string } | null;
  created: string | null;
  manager: boolean;
  owner: boolean;
  unread: ReturnType<typeof useConcernUnread>;
  inboxVersion: number;
  keyboard: { id: number; search: boolean } | null;
  failure: string | null;
  deniedId: string | null;
  direct: ConcernPerson | null;
  draft: { value: ConcernDraft; id: number } | null;
  toolbar: HTMLSpanElement | null;
  setToolbar: (node: HTMLSpanElement | null) => void;
  setDraftTitle: (title: string | null) => void;
  setDirect: (person: ConcernPerson | null) => void;
  setDraft: (draft: { value: ConcernDraft; id: number } | null) => void;
  setCreated: (id: string | null) => void;
  current: () => boolean;
  startDirect: (person: ConcernPerson) => void;
  activate: (target: ConcernTarget, seq?: number | null, primed?: boolean) => Promise<unknown>;
  denied: () => void;
}) {
  return (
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
  );
}
