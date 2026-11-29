import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "@/lib/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Loading03Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Command, CommandInput, CommandList, CommandGroup, CommandItem, CommandShortcut } from "@/components/ui/command";
import { useSidebar } from "@/components/ui/sidebar";
import { matchCommand, parseArgText, rankChoices, resolveArgs, type ArgValues, type StructuredCommand } from "@/lib/commands";
import { westernDigits } from "@/lib/phone";
import { matchesSearch } from "@/lib/search";
import { MarkSheet, useMarkMenuCommands, type AssessmentListItem } from "@/modules/assessments";
import { useAuth } from "@/modules/auth";
import { useConcernMenuCommands } from "@/modules/concerns";
import { useGroupCommands } from "@/modules/groups";
import { useScheduleCommands } from "@/modules/schedules";
import { StartSessionCommand, useSessionMenuCommands } from "@/modules/sessions";
import { useStaffCommands } from "@/modules/staff";
import { toDomesticPhone, useStudentCommands, useStudentSearchIndex, type StudentIndexRow } from "@/modules/students";
import { validAcademySlug, studentAcademyPath } from "@/lib/routing";
import { academySwitchHref } from "../switch-destination";
import { accountEntries, commandEntries, filteredCommands, type CommandEntry } from "./catalog";
import { searchAcademy } from "./actions";
import { CommandComposer } from "./composer";
import { Hints } from "./hints";
import { matchStudents, phoneDigits, typedPhone } from "./local";
import { byUsage, readUsage, recentItems, rememberRecent, rememberUse, type RecentItem } from "./recent";
import { StudentActions } from "./record-actions";
import { commandShortcut, slashOpensSearch } from "./types";
import { commandIcon } from "./icons";

type Props = { platform: "staff" | "student"; academies?: { name: string; slug: string }[]; className?: string };
export function SearchMenu(props: Props) {
  const { user, activeAcademy, loading } = useAuth();
  const pathname = usePathname();
  const candidate = pathname.split("/")[1];
  const slug = props.platform === "staff" ? activeAcademy?.slug : props.academies?.find(item => item.slug === candidate)?.slug;
  return <Menu key={`${user?.id}:${props.platform}:${activeAcademy?.id}:${activeAcademy?.role}:${slug}:${pathname}`} {...props} slug={slug} disabled={loading || !user} />;
}

type Mode =
  | { kind: "search" } | { kind: "start-session" } | { kind: "switch-academy" } | { kind: "student"; row: StudentIndexRow }
  | { kind: "compose"; id: string; initial: ArgValues; errors?: Record<string, string>; from?: string };
const SEARCH: Mode = { kind: "search" };
const REMOTE_STUDENT_LIMIT = 6;
/** What /create offers as its type, in this order. */
const CREATE_IDS = ["student-create", "group-create", "schedule-create"];

function Menu({ platform, academies = [], slug, disabled, className }: Props & { slug?: string; disabled: boolean }) {
  const { user, activeAcademy, academies: staffAcademies = [], setActiveAcademy } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false), [search, setSearch] = useState(""), [debounced, setDebounced] = useState("");
  const [mode, setMode] = useState<Mode>(SEARCH);
  const [busy, setBusy] = useState(false);
  const [highlight, setHighlight] = useState("");
  const [warm, setWarm] = useState(false);
  const commandRef = useRef<{ back: () => void }>(null);
  const inputRef = useRef<HTMLInputElement>(null), signOutForm = useRef<HTMLFormElement>(null), chosen = useRef(false);
  const text = search.trim(), query = westernDigits(text);
  useEffect(() => { const timer = setTimeout(() => setDebounced(query.slice(0, 100)), 250); return () => clearTimeout(timer); }, [query]);
  // Warm the student index once the page has settled, without waiting for the menu to open.
  useEffect(() => { const timer = setTimeout(() => setWarm(true), 300); return () => clearTimeout(timer); }, []);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (disabled) return;
      if (commandShortcut(event)) {
        event.preventDefault();
        if (!busy) { setOpen(value => !value); setSearch(""); setMode(SEARCH); }
      } else if (slashOpensSearch(event, event.target)) { event.preventDefault(); setOpen(true); }
    }
    window.addEventListener("keydown", shortcut, true); return () => window.removeEventListener("keydown", shortcut, true);
  }, [disabled, busy]);

  const staffAcademy = platform === "staff" && activeAcademy && slug === activeAcademy.slug ? activeAcademy : null;
  const index = useStudentSearchIndex(staffAcademy && user && warm ? { academyId: staffAcademy.id, userId: user.id, role: staffAcademy.role } : null);
  const [marking, setMarking] = useState<AssessmentListItem | null>(null);
  const structured = [
    ...useStudentCommands(staffAcademy, index, open),
    ...useGroupCommands(staffAcademy, open),
    ...useScheduleCommands(staffAcademy, open),
    ...useStaffCommands(staffAcademy, user?.id, open),
    ...useConcernMenuCommands(staffAcademy?.id, user?.id, open),
    ...useSessionMenuCommands(staffAcademy, open, href => choose(href)),
    ...useMarkMenuCommands(staffAcademy, open, setMarking),
  ];
  const records = useQuery({ queryKey: ["command-search", user?.id, platform, slug, debounced],
    enabled: open && mode.kind === "search" && !text.startsWith("/") && !disabled && !!slug && validAcademySlug(slug) && debounced.length >= 2,
    gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
    queryFn: async () => {
      const result = await searchAcademy({ platform, slug, query: debounced });
      if (!result.ok) throw new Error(result.message);
      if (result.value.userId !== user?.id || (platform === "staff" && result.value.academyId !== activeAcademy?.id)) throw new Error("Your account changed. Reopen search.");
      return result.value;
    },
  });

  // Only the active academy's functions are listed; other academies are reached through Switch academy.
  const otherAcademies = platform === "staff" ? staffAcademies.filter(a => a.id !== activeAcademy?.id) : academies.filter(a => a.slug !== slug);
  const structuredEntries: CommandEntry[] = structured.map(item => ({ title: item.title, href: `#command:${item.id}`, group: "Actions", keywords: `${item.name} ${item.keywords ?? ""}`, command: "structured" }));
  const catalog = commandEntries(platform, slug, activeAcademy?.role ?? null)
    // Pages the palette now creates in place are not listed twice.
    .filter(item => !(structured.some(entry => entry.id === "student-create") && item.href.endsWith("/students/new"))
      && !(structured.some(entry => entry.id === "schedule-create") && item.href.endsWith("/schedules/new")));
  // Starting a session keeps its own step flow; /start opens it.
  const linkCommands: StructuredCommand[] = catalog.filter(item => item.command === "start-session")
    .map(item => ({ id: `link:${item.href}`, name: "start", title: item.title, submitLabel: item.title, args: [], run: async () => ({ ok: true }), open: () => chooseCommand(item) }));
  // /create takes the type first, then continues as that type's own command.
  const createVariants = CREATE_IDS.flatMap(id => structured.filter(item => item.id === id));
  const createAny: StructuredCommand[] = createVariants.length ? [{
    id: "create", name: "create", title: "Create", keywords: "new add", submitLabel: "Continue", instant: true,
    args: [{ name: "type", label: "Type", kind: "choice", choices: () => createVariants.map(item => ({ value: item.id, label: item.name.replace(/^create /, ""), detail: item.title })) }],
    run: async values => { const next = createVariants.find(item => item.id === values.type); return next ? { ok: true, next } : { ok: false, message: "Choose what to create." }; },
  }] : [];
  const composable = [...createAny, ...structured];
  // Typing a full variant ("/create group …") still matches it; lists show /create alone.
  const slashable = [...composable, ...linkCommands];
  const listed = slashable.filter(item => !CREATE_IDS.includes(item.id));
  const matched = filteredCommands([...structuredEntries, ...catalog,
    ...accountEntries(platform, slug, { switchable: otherAcademies.length > 0, createAcademy: platform === "staff" && !staffAcademies.some(a => a.role === "owner") })], text);
  const recentScope = `${user?.id}:${platform}:${slug}`;
  // With nothing typed, the commands people use most (and lately) come first.
  const commands = text ? matched : byUsage(matched, open ? readUsage(recentScope) : {});
  const current = query.slice(0, 100) === debounced;
  const remoteReady = current && text.length >= 2 && records.isSuccess && !records.isFetching && !records.isPlaceholderData;
  // Earlier results stay listed while the next query loads, so the list does not flicker.
  const groups = text.length >= 2 && !records.isError ? records.data?.groups.filter(group => group.records.length) ?? [] : [];
  const searching = !!slug && text.length >= 2 && (!current || records.isFetching);

  // Students: the warm index answers at once; server results add anyone it does not hold.
  const local = matchStudents(index.rows, text);
  const remoteStudents = groups.find(group => group.label === "Students")?.records ?? [];
  const extraStudents = remoteStudents.filter(record => !local.some(match => match.row.id === record.id));
  const otherGroups = groups.filter(group => group.label !== "Students");
  const studentsFirst = local.length > 0 || !!phoneDigits(text);

  // Creating from a phone: only after the trusted search confirms no record (archived included) has it as student phone.
  const createCommand = structured.find(item => item.id === "student-create");
  const phone = typedPhone(text);
  const phoneTaken = !!phone && index.rows.some(row => row.phone === phone);
  const studentsUnavailable = !!records.data?.unavailable.includes("Students");
  const phoneFree = !!phone && !phoneTaken && remoteReady && !studentsUnavailable && remoteStudents.length < REMOTE_STUDENT_LIMIT
    && remoteStudents.every(record => { const row = index.rows.find(item => item.id === record.id); return row && row.phone !== phone; });
  const checkingPhone = !!createCommand && !!phone && !phoneTaken && !phoneFree && !records.isError && !studentsUnavailable;
  const offerName = !!createCommand && !phoneDigits(text) && !text.startsWith("/") && text.length >= 3 && !local.length && remoteReady && !remoteStudents.length;

  const recent = text ? [] : recentItems(recentScope);
  const slash = text.startsWith("/") ? matchCommand(text, slashable) : null;
  const slashCommands = text.startsWith("/") && !slash ? rankChoices(listed.map(item => ({ value: item.id, label: item.name, detail: item.title, keywords: item.keywords })), text.slice(1)) : [];

  function close() { setOpen(false); setSearch(""); setMode(SEARCH); setOpenMobile(false); }
  function choose(href: string, remember?: RecentItem) {
    if (remember) rememberRecent(recentScope, remember);
    chosen.current = true; close(); router.push(href);
  }
  function compose(command: StructuredCommand, initial: ArgValues = {}, errors?: Record<string, string>, from?: string) { setMode({ kind: "compose", id: command.id, initial, errors, from }); }
  function begin(command: StructuredCommand) { if (command.open) command.open(); else compose(command); }
  function chooseCommand(item: CommandEntry) {
    if (item.command !== "sign-out") rememberUse(recentScope, item.href);
    if (item.command === "start-session" && platform === "staff" && activeAcademy) setMode({ kind: "start-session" });
    else if (item.command === "switch-academy") setMode({ kind: "switch-academy" });
    else if (item.command === "sign-out") signOutForm.current?.requestSubmit();
    else if (item.command === "structured") { const command = structured.find(entry => `#command:${entry.id}` === item.href); if (command) begin(command); }
    else choose(item.href, item.group === "Pages" ? { title: item.title, href: item.href } : undefined);
  }
  function composeTyped(command: StructuredCommand, rest: string) {
    if (command.open && (!rest || !command.args.length)) { command.open(); return; }
    const { values, errors } = resolveArgs(command, parseArgText(rest, command));
    const variant = command.id === "create" && !errors.type ? createVariants.find(item => item.id === values.type) : undefined;
    if (variant) { compose(variant, {}, undefined, "create"); return; }
    compose(command, values, Object.keys(errors).length ? errors : undefined);
  }
  function openStudent(row: { id: string; title: string; detail?: string }) {
    choose(`/${slug}/students?record=${row.id}`, { title: row.title, detail: row.detail, href: `/${slug}/students?record=${row.id}` });
  }
  function switchAcademy(target: string) {
    const academy = platform === "staff" && staffAcademies.find(a => a.slug === target);
    if (!academy) return choose(studentAcademyPath(target));
    const destination = academySwitchHref(pathname, activeAcademy?.slug, academy);
    setActiveAcademy(academy); choose(destination);
  }
  function rootKeys(event: React.KeyboardEvent) {
    const input = inputRef.current;
    if (event.key !== "ArrowRight" || !highlight.startsWith("student:") || (input && input.selectionStart !== input.value.length)) return;
    const row = index.rows.find(item => `student:${item.id}` === highlight);
    if (row) { event.preventDefault(); setMode({ kind: "student", row }); }
  }

  const composing = mode.kind === "compose" ? composable.find(item => item.id === mode.id) : undefined;
  const groupCommand = structured.find(item => item.id === "student-group");
  const title = mode.kind === "start-session" ? "Start session" : mode.kind === "switch-academy" ? "Switch academy" : composing ? composing.title : mode.kind === "student" ? "Student" : "Search";
  const groupOrder = [...(text && commands[0] && !studentsFirst ? [commands[0].group] : []), "Actions", "Pages", "Account"];
  // Nothing typed: what was used most and lately first, then a little of everything else.
  const home = (() => {
    const shown = new Set(recent.map(item => item.href));
    const suggested = commands.filter(item => item.group !== "Account" && !shown.has(item.href)).slice(0, 5);
    for (const item of suggested) shown.add(item.href);
    const slash = listed.filter(command => !shown.has(`#command:${command.id}`) && !shown.has(command.id.replace(/^link:/, ""))).slice(0, 8);
    return { suggested, slash, pages: commands.filter(item => item.group === "Pages" && !shown.has(item.href)).slice(0, 6), account: commands.filter(item => item.group === "Account").slice(0, 4) };
  })();
  const entryGroup = (label: string, entries: CommandEntry[]) => entries.length ? <CommandGroup key={label} heading={label}>{entries.map(item => <CommandItem key={item.href} value={item.href} onSelect={() => chooseCommand(item)} className="min-h-10 cursor-pointer gap-3 px-3">
    {/* Page icons mirror the sidebar; other rows read better without one. */}
    {item.group === "Pages" && <HugeiconsIcon icon={commandIcon(item.icon)} strokeWidth={1.5} className="size-4 text-muted-foreground" />}
    <span className="min-w-0 flex-1 truncate">{item.title}</span>
    <CommandShortcut className="shrink-0 tracking-normal opacity-0 group-data-selected/command-item:opacity-100">↵</CommandShortcut>
  </CommandItem>)}</CommandGroup> : null;
  const studentRows = <>
    {(local.length > 0 || extraStudents.length > 0) && <CommandGroup heading="Students">
      {local.map(({ row, via }) => <CommandItem key={row.id} value={`student:${row.id}`} onSelect={() => openStudent({ id: row.id, title: row.name, detail: row.placement })} className="min-h-12 cursor-pointer gap-3 px-3">
        <div className="min-w-0 flex-1"><p dir="auto" className="truncate font-medium">{row.name}</p><p dir="auto" className="truncate text-xs text-muted-foreground">{[row.placement, row.archived ? "Archived" : ""].filter(Boolean).join(" · ")}</p></div>
        <span dir="ltr" className="shrink-0 text-xs tabular-nums text-muted-foreground">{via === "parent" ? `Parent ${toDomesticPhone(row.parentPhone)}` : toDomesticPhone(row.phone)}</span>
        <CommandShortcut className="tracking-normal opacity-0 group-data-selected/command-item:opacity-100">→</CommandShortcut>
      </CommandItem>)}
      {extraStudents.map(record => <CommandItem key={record.id} value={`Students:${record.id}`} onSelect={() => openStudent(record)} className="min-h-12 cursor-pointer gap-3 px-3">
        <div className="min-w-0 flex-1"><p dir="auto" className="truncate font-medium">{record.title}</p><p dir="auto" className="truncate text-xs text-muted-foreground">{record.detail}</p></div>
      </CommandItem>)}
    </CommandGroup>}
    {createCommand && (phoneFree || offerName || checkingPhone) && <CommandGroup heading="Create">
      {checkingPhone && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Checking {toDomesticPhone(phone ?? "")}…</p>}
      {phoneFree && phone && <CommandItem value="create:phone" onSelect={() => compose(createCommand, { phone })} className="min-h-11 cursor-pointer px-3">
        <span className="flex-1">Create student with <span dir="ltr" className="tabular-nums">{toDomesticPhone(phone)}</span></span><CommandShortcut className="tracking-normal">↵</CommandShortcut>
      </CommandItem>}
      {offerName && <CommandItem value="create:name" onSelect={() => compose(createCommand, { name: text })} className="min-h-11 cursor-pointer px-3">
        <span dir="auto" className="flex-1 truncate">Create student “{text}”</span><CommandShortcut className="tracking-normal">↵</CommandShortcut>
      </CommandItem>}
    </CommandGroup>}
  </>;

  return <><Button type="button" variant="outline" size="sm" aria-label="Search and commands" disabled={disabled} onClick={() => setOpen(true)}
    className={`min-w-0 flex-1 justify-start pr-1.75 text-muted-foreground ${className ?? ""}`}>
    <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} className="size-4 shrink-0" /><span className="truncate font-normal">Search</span><Kbd className="ml-auto h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Command K or Control K">⌘ K</Kbd>
  </Button><Dialog open={open} onOpenChange={value => { if (busy) return; setOpen(value); if (!value) { setSearch(""); setMode(SEARCH); } }}>
    <DialogContent aria-describedby={undefined} showCloseButton={false} onOpenAutoFocus={event => { event.preventDefault(); inputRef.current?.focus(); }} onEscapeKeyDown={event => { if (busy || mode.kind !== "search") { event.preventDefault(); if (!busy) { if (commandRef.current) commandRef.current.back(); else setMode(SEARCH); } } }} onCloseAutoFocus={event => { if (chosen.current) { chosen.current = false; event.preventDefault(); } }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }} className="top-[12%] max-h-[80dvh] rounded-[calc(var(--radius)+0.5rem)] translate-y-0 gap-3 overflow-hidden p-0 sm:max-w-xl [&_[data-slot=command-item]>svg:last-child]:hidden">
      {mode.kind !== "search" && !busy && closeButton("absolute top-3 right-3")}
      {/* Search needs no visible title: the input says what it is, and the close button sits beside it. */}
      <DialogHeader className={mode.kind === "search" ? "sr-only" : "px-4 pt-4"}><DialogTitle>{title}</DialogTitle></DialogHeader>
      {mode.kind === "switch-academy" ? <AcademyCommand academies={otherAcademies} onSelect={switchAcademy} onBack={() => setMode(SEARCH)} />
      : mode.kind === "student" ? <StudentActions student={mode.row} onBack={() => setMode(SEARCH)} onOpen={() => openStudent({ id: mode.row.id, title: mode.row.name, detail: mode.row.placement })}
          onChangeGroup={groupCommand ? () => compose(groupCommand, { student: mode.row.id }) : undefined} />
      : composing ? <CommandComposer key={mode.kind === "compose" ? `${mode.id}:${JSON.stringify(mode.initial)}` : ""} ref={commandRef} command={composing} initial={mode.kind === "compose" ? mode.initial : {}} initialErrors={mode.kind === "compose" ? mode.errors : undefined}
          onBack={() => { const from = mode.kind === "compose" ? composable.find(item => item.id === mode.from) : undefined; if (from) compose(from); else setMode(SEARCH); }} onBusyChange={setBusy}
          onDone={outcome => {
            if (outcome.next) { compose(outcome.next, {}, undefined, composing.id); return; }
            const href = outcome.href;
            chosen.current = true; close();
            if (outcome.go && href) router.push(href);
            else if (outcome.message) toast.success(outcome.message, href ? { action: { label: "Open", onClick: () => router.push(href) } } : undefined);
            outcome.after?.();
          }} />
      : mode.kind === "start-session" && activeAcademy ? <StartSessionCommand ref={commandRef} academyId={activeAcademy.id} onBack={() => setMode(SEARCH)} onBusyChange={setBusy} onComplete={close} />
      : <Command shouldFilter={false} label="Search Edra" value={highlight} onValueChange={setHighlight} onKeyDown={rootKeys} className="rounded-t-none!">
        <CommandInput ref={inputRef} autoFocus aria-label="Search Edra" placeholder="Search or type /" value={search} maxLength={200} onValueChange={setSearch}
          onKeyDown={event => { if (event.key === "Enter" && slash) { event.preventDefault(); composeTyped(slash.command, slash.rest); } }}
          end={<>{((searching && (groups.length > 0 || local.length > 0)) || (text.length >= 2 && index.loading && !index.complete)) && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} role="status" aria-label="Searching" className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}{closeButton("rounded-md")}</>} />
        <CommandList className="max-h-[55dvh]">
          {text.startsWith("/") ? <CommandGroup heading="Commands">
            {slash ? <CommandItem value={`slash:${slash.command.id}`} onSelect={() => composeTyped(slash.command, slash.rest)} className="min-h-11 cursor-pointer gap-3 px-3">
              <span className="font-mono text-sm">/{slash.command.name}</span><span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{slash.command.title}</span><CommandShortcut className="tracking-normal">↵</CommandShortcut>
            </CommandItem> : slashCommands.map(choice => <CommandItem key={choice.value} value={`slash:${choice.value}`} onSelect={() => { const command = listed.find(item => item.id === choice.value); if (command) begin(command); }} className="min-h-11 cursor-pointer gap-3 px-3">
              <span className="font-mono text-sm">/{choice.label}</span><span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{choice.detail}</span>
            </CommandItem>)}
            {!slash && !slashCommands.length && <p role="status" className="px-4 py-6 text-center text-sm text-muted-foreground">No commands</p>}
          </CommandGroup> : <>
          {searching && !groups.length && !local.length && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Searching…</p>}
          {current && text.length >= 2 && records.isError && <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-sm"><span>{records.error.message}</span><Button variant="ghost" size="sm" onClick={() => void records.refetch()}>Retry</Button></div>}
          {recent.length > 0 && <CommandGroup heading="Recent">{recent.map(item => <CommandItem key={item.href} value={`recent:${item.href}`} onSelect={() => choose(item.href, item)} className="min-h-10 cursor-pointer gap-3 px-3">
            <span dir="auto" className="min-w-0 flex-1 truncate">{item.title}</span>{item.detail && <span dir="auto" className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{item.detail}</span>}
          </CommandItem>)}</CommandGroup>}
          {studentsFirst && studentRows}
          {text ? [...new Set(groupOrder)].map(label => entryGroup(label, commands.filter(item => item.group === label).slice(0, 8))) : <>
            {entryGroup("Suggested", home.suggested)}
            {home.slash.length > 0 && <CommandGroup heading="Commands">{home.slash.map(command => <CommandItem key={command.id} value={`slash:${command.id}`} onSelect={() => begin(command)} className="min-h-10 cursor-pointer gap-3 px-3">
              <span className="font-mono text-sm">/{command.name}</span><span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{command.title}</span>
            </CommandItem>)}</CommandGroup>}
            {entryGroup("Pages", home.pages)}
            {entryGroup("Account", home.account)}
          </>}
          {!studentsFirst && studentRows}
          {otherGroups.map(group => <CommandGroup key={group.label} heading={group.label}>{group.records.map(record => <CommandItem key={`${group.label}:${record.id}`} value={`${group.label}:${record.id}`} onSelect={() => choose(`/${slug}/${record.path}`, { title: record.title, detail: record.detail, href: `/${slug}/${record.path}` })} className="min-h-12 cursor-pointer gap-3 px-3">
            <div className="min-w-0 flex-1"><p dir="auto" className="truncate font-medium">{record.title}</p><p dir="auto" className="truncate text-xs text-muted-foreground">{record.detail}</p></div>
          </CommandItem>)}</CommandGroup>)}
          {!searching && !groups.length && !local.length && !commands.length && !recent.length && !records.isError && !records.data?.unavailable.length && !(phoneFree || offerName || checkingPhone) && <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">No results</p>}
          {current && text.length >= 2 && !!records.data?.unavailable.length && <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-sm"><span>{records.data.unavailable.join(", ")} unavailable</span><Button variant="ghost" size="sm" onClick={() => void records.refetch()}>Retry</Button></div>}
          {staffAcademy && index.failed && text.length >= 2 && <p role="status" className="px-3 py-2 text-xs text-muted-foreground">Showing server results only</p>}
          </>}
        </CommandList>
        <Hints items={[
          ...(highlight.startsWith("student:") ? [{ keys: "→", label: "Actions", onClick: () => press("ArrowRight") }] : []),
          { keys: "↵", label: "Open", onClick: () => press("Enter") }, { keys: "Esc", label: "Close", onClick: close },
        ]} />
      </Command>}
    </DialogContent>
  </Dialog>{marking && staffAcademy && <MarkSheet academy={staffAcademy} item={marking} onClose={() => setMarking(null)} />}<form ref={signOutForm} action="/auth/signout" method="post" hidden /></>;
}

/** Hint buttons act like their key on the focused field, which keeps focus (see Hints). */
function press(key: string) {
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function closeButton(className: string) {
  return <DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label="Close" className={`shrink-0 text-muted-foreground ${className}`}><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-4" /></Button></DialogClose>;
}

function AcademyCommand({ academies, onSelect, onBack }: { academies: { name: string; slug: string }[]; onSelect: (slug: string) => void; onBack: () => void }) {
  const [search, setSearch] = useState("");
  const shown = academies.filter(academy => matchesSearch(academy.name, search));
  return <Command shouldFilter={false} label="Switch academy" className="rounded-t-none!">
    <CommandInput autoFocus aria-label="Find academy" placeholder="Find academy" value={search} maxLength={100} onValueChange={setSearch} />
    <CommandList className="max-h-[55dvh]">
      {shown.length ? <CommandGroup>{shown.map(academy => <CommandItem key={academy.slug} value={academy.slug} onSelect={() => onSelect(academy.slug)} className="min-h-11 cursor-pointer gap-3 px-3">
        <span dir="auto" className="min-w-0 flex-1 truncate">{academy.name}</span><CommandShortcut className="tracking-normal opacity-0 group-data-selected/command-item:opacity-100">↵</CommandShortcut>
      </CommandItem>)}</CommandGroup> : <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">No academies</p>}
    </CommandList>
    <Hints items={[{ keys: "↵", label: "Open", onClick: () => press("Enter") }, { keys: "Esc", label: "Back", onClick: onBack }]} />
  </Command>;
}
