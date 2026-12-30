import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSettingsSection } from "@/lib/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Loading03Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Command, CommandInput, CommandList, CommandGroup, CommandItem, CommandShortcut } from "@/components/ui/command";
import { useSidebar } from "@/components/ui/sidebar";
import { matchCommand, parseArgText, rankChoices, resolveArgs, type ArgValues, type CommandOutcome, type StructuredCommand } from "@/lib/commands";
import { westernDigits } from "@/lib/phone";
import { matchesSearch } from "@/lib/search";
import { AssessmentSheet, useMarkMenuCommands, type AssessmentListItem } from "@/modules/assessments";
import { useAttendanceMenuCommands } from "@/modules/attendance";
import { useAcademyScope, useAuth } from "@/modules/auth";
import { useConcernMenuCommands } from "@/modules/concerns";
import { useGroupCommands } from "@/modules/groups";
import { useScheduleCommands } from "@/modules/schedules";
import { useContentMenuCommands } from "@/modules/content";
import { StartSessionCommand, useSessionMenuCommands } from "@/modules/sessions";
import { useStaffCommands } from "@/modules/staff";
import { toDomesticPhone, useBookingRegistrationStatus, useStudentCodeCommands, useStudentCommands, useStudentInviteCommands, useStudentSearchIndex, type StudentIndexRow } from "@/modules/students";
import { validAcademySlug, publicHref } from "@/lib/routing";
import { allStudentItems } from "../manifest";
import { settingsEntries } from "./settings";
import { requestSettingsTarget } from "../use-settings-target";
import { academySwitchHref } from "../switch-destination";
import { accountEntries, commandEntries, filteredCommands, type CommandEntry } from "./catalog";
import { searchAcademy } from "./actions";
import { CommandComposer } from "./composer";
import { Hints } from "./hints";
import { matchStudents, phoneDigits, typedPhone } from "./local";
import { byUsage, readUsage, recentItems, rememberRecent, rememberUse, type RecentItem } from "./recent";
import { StudentActions } from "./record-actions";
import { commandShortcut, OPEN_SEARCH_EVENT, slashOpensSearch, slashOpensSettingsSearch } from "./types";
import { commandIcon } from "./icons";

type Props = { platform: "staff" | "student"; academies?: { name: string; slug: string; participationType?: string | null }[]; className?: string };
export function SearchMenu(props: Props) {
  const { user, activeAcademy, loading } = useAuth();
  const pathname = usePathname();
  const candidate = pathname.split("/")[1];
  const slug = props.platform === "staff" ? activeAcademy?.slug : props.academies?.find(item => item.slug === candidate)?.slug;
  return <Menu key={`${user?.id}:${props.platform}:${activeAcademy?.id}:${activeAcademy?.role}:${slug}:${pathname}`} {...props} slug={slug} disabled={loading || !user} />;
}

type Mode =
  | { kind: "search" } | { kind: "start-session" } | { kind: "switch-academy" } | { kind: "student"; row: StudentIndexRow }
  | { kind: "compose"; id: string; initial: ArgValues; errors?: Record<string, string>; failure?: string; from?: string };
const SEARCH: Mode = { kind: "search" };
const REMOTE_STUDENT_LIMIT = 6;
/** Types offered by branched commands, in order. Slash lists show only the branch command. */
// `ids` maps each variant to the noun its title uses, so a title names only what the role can do.
const BRANCHES: Record<string, { title: string; ids: Record<string, string>; people?: boolean }> = {
  create: { title: "Create", ids: { "student-create": "students", "group-create": "groups", "schedule-create": "schedules" } },
  suspend: { title: "Suspend", ids: { "student-suspend": "students", "staff-suspend": "instructors" }, people: true },
  restore: { title: "Restore", ids: { "student-restore": "students", "staff-restore": "instructors" }, people: true },
  invite: { title: "Invite", ids: { "student-invite": "students", "staff-invite": "instructors" } },
  generate: { title: "Generate", ids: { "coupon-generate": "coupons", "codes-generate": "student codes" } },
};
const BRANCHED = Object.values(BRANCHES).flatMap(item => Object.keys(item.ids));
/** "a", "a or b", "a, b or c". */
const orList = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
const SEP = "|";

/**
 * One command whose first argument picks a variant (/create → /create group). With `people`, each variant's
 * first-argument choices are listed too, under their own headings, and picking one prefills it (/suspend → Amal).
 */
function branch(id: string, title: string, variants: StructuredCommand[], people = false): StructuredCommand[] {
  if (!variants.length) return [];
  return [{
    id, name: id, title, submitLabel: "Continue", instant: true,
    args: [{ name: "type", label: "Type", kind: "choice", choices: () => [
      ...variants.map(item => ({ value: item.id, label: item.name.slice(id.length + 1), detail: item.title, group: people ? "Type" : undefined })),
      ...(people ? variants.flatMap(item => {
        const first = item.args[0];
        return first?.kind === "choice" ? (first.choices?.({}) ?? []).map(choice => ({ ...choice, value: `${item.id}${SEP}${choice.value}`, group: `${first.label}s` })) : [];
      }) : []),
    ] }],
    run: async values => {
      const target = branchTarget(variants, values.type);
      return target ? { ok: true, next: target.command, nextValues: target.values } : { ok: false, message: "Choose one of the options." };
    },
  }];
}
function branchTarget(variants: StructuredCommand[], value: string | undefined) {
  const [id, picked] = (value ?? "").split(SEP);
  const command = variants.find(item => item.id === id);
  return command && { command, values: picked === undefined ? {} : { [command.args[0].name]: picked } };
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

  return <><Button type="button" variant="outline" size="sm" aria-label="Search and commands" disabled={disabled} onClick={() => { setInitialSearch(""); setOpenSeq(count => count + 1); setClosing(false); setOpen(true); }}
    className={`min-w-0 flex-1 justify-start pr-1.75 text-muted-foreground ${className ?? ""}`}>
    <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} className="size-4 shrink-0" /><span className="truncate font-normal">Search</span><KbdGroup className="ml-auto"><Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Command K or Control K">⌘ K</Kbd><Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Slash">/</Kbd></KbdGroup>
  </Button>{(open || closing) && <SearchMenuDialog key={openSeq} platform={platform} academies={academies} slug={slug} disabled={disabled} open={open} initialSearch={initialSearch} busy={busy} onBusyChange={setBusy} onOpenChange={value => { if (!busy) { if (value) { setClosing(false); setOpen(true); } else { setClosing(true); setOpen(false); } } }} onSettled={() => setClosing(false)} onMark={setMarking} index={index} staffAcademy={staffAcademy} settingsScope={settingsScope} />}{marking && staffAcademy && <AssessmentSheet academy={staffAcademy} type={marking.type} id={marking.id} tab="mark" opener={null} onClose={() => setMarking(null)} />}</>;
}

/** Mounted only while the search dialog is open or animating closed, keeping idle pages and sidebar toggles free of command hooks. */
function SearchMenuDialog({ platform, academies = [], slug, disabled, open, initialSearch, busy, onBusyChange, onOpenChange, onSettled, onMark, index, staffAcademy, settingsScope }: Props & {
  slug?: string;
  disabled: boolean;
  open: boolean;
  initialSearch: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onOpenChange: (open: boolean) => void;
  onSettled: () => void;
  onMark: (item: AssessmentListItem | null) => void;
  index: ReturnType<typeof useStudentSearchIndex>;
  staffAcademy: ReturnType<typeof useAuth>["activeAcademy"];
  settingsScope: boolean;
}) {
  const { user, activeAcademy, academies: staffAcademies = [], setActiveAcademy } = useAuth();
  const isCurrent = useAcademyScope();
  const router = useRouter();
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const [search, setSearch] = useState(initialSearch), [debounced, setDebounced] = useState("");
  const [mode, setMode] = useState<Mode>(SEARCH);
  const instantRunning = useRef(false);
  const [highlight, setHighlight] = useState("");
  const commandRef = useRef<{ back: () => void }>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null), signOutForm = useRef<HTMLFormElement>(null), chosen = useRef(false);
  const text = search.trim(), query = westernDigits(text);
  useEffect(() => { const timer = setTimeout(() => setDebounced(query.slice(0, 100)), 250); return () => clearTimeout(timer); }, [query]);

  const structured = [
    ...useStudentCommands(staffAcademy, index, open),
    ...useStudentInviteCommands(staffAcademy, dialogRef),
    ...useGroupCommands(staffAcademy, open),
    ...useScheduleCommands(staffAcademy, open),
    ...useStaffCommands(staffAcademy, user?.id, open),
    ...useConcernMenuCommands(staffAcademy?.id, user?.id, open),
    ...useSessionMenuCommands(staffAcademy, open, href => choose(href)),
    ...useAttendanceMenuCommands(staffAcademy, index, open),
    ...useMarkMenuCommands(staffAcademy, open, onMark),
    ...useContentMenuCommands(staffAcademy, user?.id, open, index.rows),
    ...useStudentCodeCommands(staffAcademy, user?.id, open),
  ];
  const records = useQuery({ queryKey: ["command-search", user?.id, platform, slug, debounced],
    enabled: open && mode.kind === "search" && !settingsScope && !text.startsWith("/") && !disabled && !!slug && validAcademySlug(slug) && debounced.length >= 2,
    gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
    queryFn: async () => {
      const result = await searchAcademy({ platform, slug, query: debounced });
      if (!result.ok) throw new Error(result.message);
      if (result.value.userId !== user?.id || (platform === "staff" && result.value.academyId !== activeAcademy?.id)) throw new Error("Your account changed. Reopen search.");
      return result.value;
    },
  });

  const registrations = useBookingRegistrationStatus(platform === "staff");
  // Only the active academy's functions are listed; other academies are reached through Switch academy.
  const otherAcademies = platform === "staff" ? staffAcademies.filter(a => a.id !== activeAcademy?.id) : academies.filter(a => a.slug !== slug);
  const structuredEntries: CommandEntry[] = structured.map(item => ({ title: item.title, href: `#command:${item.id}`, group: "Actions", keywords: `${item.name} ${item.keywords ?? ""}`, command: "structured" }));
  const catalog = commandEntries(platform, slug, activeAcademy?.role ?? null)
    // Registrations is only listed once the academy has one, as in the sidebar.
    .filter(item => !(registrations.hidden && item.href.endsWith("/manage/bookings")))
    // Pages the palette now creates in place are not listed twice.
    .filter(item => !(structured.some(entry => entry.id === "student-create") && item.href.endsWith("/students/new"))
      && !(structured.some(entry => entry.id === "schedule-create") && item.href.endsWith("/schedules?create=open")));
  // Starting a session keeps its own step flow; /start opens it. Student portal gets quick page commands (no /academy).
  const linkCommands: StructuredCommand[] = [
    ...catalog.filter(item => item.command === "start-session")
      .map(item => ({ id: `link:${item.href}`, name: "start", title: item.title, submitLabel: item.title, args: [], run: async () => ({ ok: true as const }), open: () => chooseCommand(item) })),
    ...(platform === "staff" && otherAcademies.length ? [{ id: "academy", name: "academy", title: "Switch academy", keywords: "switch change academy", submitLabel: "Switch", args: [], run: async () => ({ ok: true as const }), open: () => setMode({ kind: "switch-academy" }) }] : []),
    ...(platform === "student" ? allStudentItems().filter(item => item.href !== "/learn").map(item => ({
      id: `student-nav:${item.href}`, name: item.label.toLowerCase().replace(/\s+/g, "-"), title: `Open ${item.label}`, submitLabel: `Open ${item.label}`, args: [],
      run: async () => ({ ok: true as const }), open: () => choose(publicHref(item.href)),
    })) : []),
  ];
  // Branched commands take the type first, then continue as that type's own command.
  const variantsOf = (ids: string[]) => ids.flatMap(id => structured.filter(item => item.id === id));
  const branches = Object.entries(BRANCHES).flatMap(([id, item]) => {
    const variants = variantsOf(Object.keys(item.ids));
    return branch(id, `${item.title} ${orList(variants.map(variant => item.ids[variant.id]))}`, variants, item.people);
  });
  const composable = [...branches, ...structured];
  // Typing a full variant ("/create group …") still matches it; lists show the branch alone.
  const slashable = [...composable, ...linkCommands];
  const listed = slashable.filter(item => !BRANCHED.includes(item.id));
  const settingsList = platform === "staff" ? settingsEntries(slug, activeAcademy?.role ?? null).filter(item => !(registrations.hidden && item.href.includes("/manage/bookings"))) : [];
  const settingsMatches = text ? filteredCommands(settingsList, text) : settingsList;
  // Settings rows join the general results only once something is typed, so the home list stays short.
  const matched = filteredCommands([...structuredEntries, ...catalog, ...(text ? settingsList : []),
    ...accountEntries(platform, slug, { switchable: platform === "staff" && otherAcademies.length > 0, createAcademy: platform === "staff" && !staffAcademies.some(a => a.role === "owner") })], text);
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

  const recent = text || settingsScope ? [] : recentItems(recentScope);
  const slash = !settingsScope && text.startsWith("/") ? matchCommand(text, slashable) : null;
  const slashCommands = !settingsScope && text.startsWith("/") && !slash ? rankChoices(listed.map(item => ({ value: item.id, label: item.name, detail: item.title, keywords: item.keywords })), text.slice(1)) : [];

  // The view stays as it is while the dialog animates out (resetting here flashed the search list); onCloseAutoFocus resets it.
  function close() { onOpenChange(false); setOpenMobile(false); }
  function choose(href: string, remember?: RecentItem) {
    if (remember) rememberRecent(recentScope, remember);
    chosen.current = true; close(); router.push(href);
  }
  function compose(command: StructuredCommand, initial: ArgValues = {}, errors?: Record<string, string>, from?: string) { setMode({ kind: "compose", id: command.id, initial, errors, from }); }
  function finish(command: StructuredCommand, outcome: Extract<CommandOutcome, { ok: true }>) {
    if (outcome.next) { begin(outcome.next, outcome.nextValues, command.id); return; }
    const href = outcome.href;
    chosen.current = true; close();
    if (outcome.go && href) router.push(href);
    else if (outcome.message) toast.success(outcome.message, href ? { action: { label: "Open", onClick: () => router.push(href) } } : undefined);
    outcome.after?.();
  }
  async function runInstant(command: StructuredCommand, values: ArgValues, from?: string) {
    if (instantRunning.current) return;
    instantRunning.current = true;
    onBusyChange(true);
    const outcome = await command.run(values).catch(() => ({ ok: false as const, message: "Something went wrong. Try again." }));
    instantRunning.current = false;
    onBusyChange(false);
    if (staffAcademy && !isCurrent(staffAcademy.id)) return;
    if (outcome.ok) finish(command, outcome);
    else setMode({ kind: "compose", id: command.id, initial: values, failure: outcome.message, from });
  }
  function begin(command: StructuredCommand, initial: ArgValues = {}, from?: string) {
    if (command.open) command.open();
    else if (command.instant && !command.args.length) void runInstant(command, initial, from);
    else compose(command, initial, undefined, from);
  }
  function chooseCommand(item: CommandEntry) {
    if (item.command !== "sign-out") rememberUse(recentScope, item.href);
    if (item.command === "start-session" && platform === "staff" && activeAcademy) setMode({ kind: "start-session" });
    else if (item.command === "switch-academy") setMode({ kind: "switch-academy" });
    else if (item.command === "sign-out") signOutForm.current?.requestSubmit();
    else if (item.command === "structured") { const command = structured.find(entry => `#command:${entry.id}` === item.href); if (command) begin(command); }
    else { if (item.target) requestSettingsTarget(item.target); choose(item.href, item.group === "Pages" ? { title: item.title, href: item.href } : undefined); }
  }
  function composeTyped(command: StructuredCommand, rest: string) {
    // /academy 3 switches to the third academy in the switcher's list.
    const quick = command.id === "academy" && /^\d+$/.test(rest) ? otherAcademies[Number(rest) - 1] : undefined;
    if (quick) { switchAcademy(quick.slug); return; }
    if (command.open && (!rest || !command.args.length)) { command.open(); return; }
    const { values, errors } = resolveArgs(command, parseArgText(rest, command));
    const variants = BRANCHES[command.id] ? variantsOf(Object.keys(BRANCHES[command.id].ids)) : null;
    const target = variants && !errors.type ? branchTarget(variants, values.type) : undefined;
    if (target) { begin(target.command, target.values, command.id); return; }
    if (command.instant && !command.args.length) { begin(command); return; }
    compose(command, values, Object.keys(errors).length ? errors : undefined);
  }
  function openStudent(row: { id: string; title: string; detail?: string }) {
    choose(`/${slug}/students?record=${row.id}`, { title: row.title, detail: row.detail, href: `/${slug}/students?record=${row.id}` });
  }
  function switchAcademy(target: string) {
    const academy = platform === "staff" && staffAcademies.find(a => a.slug === target);
    if (!academy) return;
    const destination = academySwitchHref(pathname, activeAcademy?.slug, academy);
    setActiveAcademy(academy); choose(destination);
  }
  function rootKeys(event: React.KeyboardEvent) {
    if (busy && event.key === "Enter") { event.preventDefault(); return; }
    const input = inputRef.current;
    if (event.key !== "ArrowRight" || !highlight.startsWith("student:") || (input && input.selectionStart !== input.value.length)) return;
    const row = index.rows.find(item => `student:${item.id}` === highlight);
    if (row) { event.preventDefault(); setMode({ kind: "student", row }); }
  }

  const composing = mode.kind === "compose" ? composable.find(item => item.id === mode.id) : undefined;
  const groupCommand = structured.find(item => item.id === "student-group");
  const accessCommand = structured.find(item => item.id === "access");
  const suspendStudentCommand = structured.find(item => item.id === "student-suspend");
  const restoreStudentCommand = structured.find(item => item.id === "student-restore");
  const title = mode.kind === "start-session" ? "Start session" : mode.kind === "switch-academy" ? "Switch academy" : composing ? composing.title : mode.kind === "student" ? "Student" : "Search";
  const groupOrder = [...(text && commands[0] && !studentsFirst ? [commands[0].group] : []), "Actions", "Pages", "Settings", "Account"];
  // Nothing typed: what was used most and lately first, then a little of everything else.
  const home = (() => {
    const shown = new Set(recent.map(item => item.href));
    const suggested = commands.filter(item => item.group !== "Account" && !shown.has(item.href)).slice(0, 5);
    for (const item of suggested) shown.add(item.href);
    const slash = listed.filter(command => !shown.has(`#command:${command.id}`) && !shown.has(command.id.replace(/^link:/, ""))).slice(0, 8);
    return { suggested, slash, pages: commands.filter(item => item.group === "Pages" && !shown.has(item.href)).slice(0, 6), account: commands.filter(item => item.group === "Account").slice(0, 4) };
  })();
  const entryGroup = (label: string, entries: CommandEntry[]) => entries.length ? <CommandGroup key={label} heading={label}>{entries.map(item => <CommandItem key={`${item.href}|${item.title}`} value={`${item.href}|${item.title}`} onSelect={() => chooseCommand(item)} className="min-h-10 cursor-pointer gap-3 px-3">
    {/* Page icons mirror the sidebar; other rows read better without one. */}
    {item.group === "Pages" && <HugeiconsIcon icon={commandIcon(item.icon)} strokeWidth={1.5} className="size-4 text-muted-foreground" />}
    <span className="min-w-0 flex-1 truncate">{item.title}</span>
    {item.detail && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{item.detail}</span>}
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
    {createCommand && (phoneFree || checkingPhone) && <CommandGroup heading="Create">
      {checkingPhone && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Checking {toDomesticPhone(phone ?? "")}…</p>}
      {phoneFree && phone && <CommandItem value="create:phone" onSelect={() => compose(createCommand, { phone })} className="min-h-11 cursor-pointer px-3">
        <span className="flex-1">Create student with <span dir="ltr" className="tabular-nums">{toDomesticPhone(phone)}</span></span><CommandShortcut className="tracking-normal">↵</CommandShortcut>
      </CommandItem>}
    </CommandGroup>}
  </>;

  return <><Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ref={dialogRef} aria-describedby={undefined} showCloseButton={false} onOpenAutoFocus={event => { event.preventDefault(); inputRef.current?.focus(); }} onEscapeKeyDown={event => { if (busy || mode.kind !== "search") { event.preventDefault(); if (!busy) { if (commandRef.current) commandRef.current.back(); else setMode(SEARCH); } } }} onCloseAutoFocus={event => { setSearch(""); setMode(SEARCH); if (chosen.current) { chosen.current = false; event.preventDefault(); } onSettled(); }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }} className="top-[12%] max-h-[80dvh] rounded-[calc(var(--radius)+0.5rem)] translate-y-0 gap-3 overflow-hidden p-0 sm:max-w-xl [&_[data-slot=command-item]>svg:last-child]:hidden">
      {mode.kind !== "search" && !busy && closeButton("absolute top-3 right-3")}
      {/* Search needs no visible title: the input says what it is, and the close button sits beside it. */}
      <DialogHeader className={mode.kind === "search" ? "sr-only" : "px-4 pt-4"}><DialogTitle>{title}</DialogTitle></DialogHeader>
      {mode.kind === "switch-academy" ? <AcademyCommand academies={otherAcademies} onSelect={switchAcademy} onBack={() => setMode(SEARCH)} />
      : mode.kind === "student" ? <StudentActions student={mode.row} onBack={() => setMode(SEARCH)} onOpen={() => openStudent({ id: mode.row.id, title: mode.row.name, detail: mode.row.placement })}
          onChangeGroup={groupCommand ? () => compose(groupCommand, { student: mode.row.id }) : undefined}
          onAccess={accessCommand ? () => compose(accessCommand, { student: mode.row.id }) : undefined}
          onSuspend={suspendStudentCommand ? () => compose(suspendStudentCommand, { student: mode.row.id }) : undefined}
          onRestore={restoreStudentCommand ? () => compose(restoreStudentCommand, { student: mode.row.id }) : undefined} />
      : composing ? <CommandComposer key={mode.kind === "compose" ? `${mode.id}:${JSON.stringify(mode.initial)}` : ""} ref={commandRef} command={composing} initial={mode.kind === "compose" ? mode.initial : {}} initialErrors={mode.kind === "compose" ? mode.errors : undefined} initialFailure={mode.kind === "compose" ? mode.failure : undefined}
          onBack={() => { const from = mode.kind === "compose" ? composable.find(item => item.id === mode.from) : undefined; if (from) compose(from); else setMode(SEARCH); }} onBusyChange={onBusyChange}
          onDone={outcome => finish(composing, outcome)} />
      : mode.kind === "start-session" && activeAcademy ? <StartSessionCommand ref={commandRef} academyId={activeAcademy.id} onBack={() => setMode(SEARCH)} onBusyChange={onBusyChange} onComplete={close} />
      : <Command shouldFilter={false} label="Search Edra" value={highlight} onValueChange={setHighlight} onKeyDown={rootKeys} className="rounded-t-none!">
        <CommandInput ref={inputRef} autoFocus aria-label={settingsScope ? "Search settings" : "Search Edra"} placeholder={settingsScope ? "Search settings" : "Search or type /"} value={search} maxLength={200} readOnly={busy} onValueChange={setSearch}
          onKeyDown={event => { if (event.key === "Enter" && slash) { event.preventDefault(); composeTyped(slash.command, slash.rest); } }}
          end={<>{(busy || (searching && (groups.length > 0 || local.length > 0)) || (text.length >= 2 && index.loading && !index.complete)) && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} role="status" aria-label={busy ? "Working" : "Searching"} className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}{!busy && closeButton("rounded-md")}</>} />
        <CommandList inert={busy} className="max-h-[55dvh]">
          {settingsScope ? <>
            {text ? entryGroup("Settings", settingsMatches.slice(0, 12))
              : [...new Set(settingsList.map(item => item.detail ?? ""))].map(page => entryGroup(page, settingsList.filter(item => (item.detail ?? "") === page)))}
            {!settingsMatches.length && <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">No results</p>}
          </> : text.startsWith("/") ? <CommandGroup heading="Commands">
            {slash ? <CommandItem value={`slash:${slash.command.id}`} onSelect={() => composeTyped(slash.command, slash.rest)} className="min-h-11 cursor-pointer gap-3 px-3">
              <span className="font-mono text-sm">/{slash.command.name}</span><span className="min-w-0 flex-1 truncate text-end text-sm text-muted-foreground">{slash.command.title}</span><CommandShortcut className="tracking-normal">↵</CommandShortcut>
            </CommandItem> : slashCommands.map(choice => <CommandItem key={choice.value} value={`slash:${choice.value}`} onSelect={() => { const command = listed.find(item => item.id === choice.value); if (command) begin(command); }} className="min-h-11 cursor-pointer gap-3 px-3">
              <span className="font-mono text-sm">/{choice.label}</span><span className="min-w-0 flex-1 truncate text-end text-sm text-muted-foreground">{choice.detail}</span>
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
              <span className="font-mono text-sm">/{command.name}</span><span className="min-w-0 flex-1 truncate text-end text-sm text-muted-foreground">{command.title}</span>
            </CommandItem>)}</CommandGroup>}
            {entryGroup("Pages", home.pages)}
            {entryGroup("Account", home.account)}
          </>}
          {!studentsFirst && studentRows}
          {otherGroups.map(group => <CommandGroup key={group.label} heading={group.label}>{group.records.map(record => <CommandItem key={`${group.label}:${record.id}`} value={`${group.label}:${record.id}`} onSelect={() => choose(`/${slug}/${record.path}`, { title: record.title, detail: record.detail, href: `/${slug}/${record.path}` })} className="min-h-12 cursor-pointer gap-3 px-3">
            <div className="min-w-0 flex-1"><p dir="auto" className="truncate font-medium">{record.title}</p><p dir="auto" className="truncate text-xs text-muted-foreground">{record.detail}</p></div>
          </CommandItem>)}</CommandGroup>)}
          {!searching && !groups.length && !local.length && !commands.length && !recent.length && !records.isError && !records.data?.unavailable.length && !(phoneFree || checkingPhone) && <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">No results</p>}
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
  </Dialog><form ref={signOutForm} action="/auth/signout" method="post" hidden /></>;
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
  // 1–9 and 0 (for the tenth) switch at once.
  function quick(event: React.KeyboardEvent) {
    if (!/^\d$/.test(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = shown[(Number(event.key) || 10) - 1];
    if (target) { event.preventDefault(); onSelect(target.slug); }
  }
  return <Command shouldFilter={false} label="Switch academy" onKeyDown={quick} className="rounded-t-none!">
    <CommandInput autoFocus aria-label="Find academy" placeholder="Find academy" value={search} maxLength={100} onValueChange={setSearch} />
    <CommandList className="max-h-[55dvh]">
      {shown.length ? <CommandGroup>{shown.map((academy, position) => <CommandItem key={academy.slug} value={academy.slug} onSelect={() => onSelect(academy.slug)} className="min-h-11 cursor-pointer gap-3 px-3">
        <span dir="auto" className="min-w-0 flex-1 truncate">{academy.name}</span>{position < 10 && <Kbd aria-label={`Press ${(position + 1) % 10}`}>{(position + 1) % 10}</Kbd>}
      </CommandItem>)}</CommandGroup> : <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">No academies</p>}
    </CommandList>
    <Hints items={[{ keys: "↵", label: "Open", onClick: () => press("Enter") }, { keys: "Esc", label: "Back", onClick: onBack }]} />
  </Command>;
}
