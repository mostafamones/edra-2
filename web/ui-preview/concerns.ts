import type { ConcernDetail, ConcernInboxEntry, ConcernMessage, SendMessageInput } from "../src/modules/concerns/validation";

/**
 * Staff concerns fixture: one in-memory academy inbox behind the concern actions and the browser reads (`supabase.ts`).
 * `state=empty` has no concerns, `state=loading` never answers the inbox, and `state=error` fails the inbox's first read and its one automatic retry.
 */
const state = new URLSearchParams(location.search).get("state");
export const ME = "preview-staff";
const ACADEMY = "preview-academy";
const user = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const MONA = user(1), OMAR = user(2), SALMA = user(3);
export const team = [
  { id: MONA, name: "Mona Adel", role: "admin" }, { id: OMAR, name: "Omar Hassan", role: "instructor" }, { id: SALMA, name: "Salma Nabil · سلمى نبيل", role: "instructor" },
] as const;
const names: Record<string, string> = { [ME]: "Yassin Tamer", ...Object.fromEntries(team.map(person => [person.id, person.name])) };
const minutes = (n: number) => new Date(Date.parse("2026-10-28T12:00:00Z") + n * 60_000).toISOString();

type Fixture = { detail: ConcernDetail; messages: ConcernMessage[]; pinned?: boolean; updatedAt: string };
const participant = (userId: string, lastReadSeq: number) => ({ userId, name: names[userId], avatarPath: null, lastReadSeq, readAt: lastReadSeq ? minutes(-30) : null });
const detail = (id: string, title: string, extra: Partial<ConcernDetail>): ConcernDetail => ({
  id, title, status: "ongoing", createdAt: minutes(-600), createdBy: MONA, settledAt: null, outcome: null, lastSeq: 0, muted: false,
  version: 1, settledBy: null, settledByName: null, canManage: false, direct: false, participants: [], ...extra,
});
let seq = 0;
const message = (concernId: string, authorId: string, at: number, body: string, extra: Partial<ConcernMessage> = {}): ConcernMessage => {
  seq += 1;
  return { id: `${concernId}-m${seq}`, concernId, seq, revision: seq, authorId, authorName: names[authorId], body, mentions: [], createdAt: minutes(at), editedAt: null, deletedAt: null, replyTo: null, reactions: [], attachments: [], records: [], ...extra };
};

function attendance(): Fixture {
  const id = "attendance";
  const first = message(id, MONA, -95, "Scientific A missed two Monday classes in a row. Can someone check whether the bus schedule changed?");
  const second = message(id, MONA, -94, "Parents haven't replied yet.");
  const mine = message(id, ME, -60, "I'll call the transport office today. شكراً يا منى", { reactions: [{ emoji: "👍", userIds: [MONA] }] });
  const reply = message(id, OMAR, -20, "The 4 pm route moved to 4:30 pm this week, so students arrive after attendance closes.", {
    replyTo: { id: mine.id, seq: mine.seq, authorId: ME, authorName: names[ME], body: mine.body, deleted: false, media: null },
  });
  const last = message(id, OMAR, -19, "Long route names stay readable: Nasr City – Heliopolis – New Cairo · مدينة نصر – مصر الجديدة – القاهرة الجديدة");
  const messages = [first, second, mine, reply, last];
  return { updatedAt: last.createdAt, messages, detail: detail(id, "Attendance follow-up · متابعة الحضور", {
    lastSeq: last.seq, participants: [participant(ME, mine.seq), participant(MONA, mine.seq), participant(OMAR, last.seq)],
  }) };
}
function staffRoom(): Fixture {
  const id = "staff-room";
  const welcome = message(id, SALMA, -300, "Exam papers are in the staff room cabinet.");
  return { pinned: true, updatedAt: welcome.createdAt, messages: [welcome], detail: detail(id, "Staff room", {
    lastSeq: welcome.seq, participants: [participant(ME, welcome.seq), participant(MONA, welcome.seq), participant(OMAR, welcome.seq), participant(SALMA, welcome.seq)],
  }) };
}
function direct(): Fixture {
  const id = "direct-salma";
  return { updatedAt: minutes(-200), messages: [], detail: detail(id, "Direct message", { direct: true, participants: [participant(ME, 0), participant(SALMA, 0)] }) };
}
function settled(): Fixture {
  const id = "fees";
  const note = message(id, MONA, -2000, "October fee reminders went out to every family.");
  return { updatedAt: note.createdAt, messages: [note], detail: detail(id, "October fee reminders", {
    status: "settled", settledAt: minutes(-1900), settledBy: MONA, settledByName: names[MONA], outcome: "All reminders delivered.", lastSeq: note.seq,
    participants: [participant(ME, note.seq), participant(MONA, note.seq)],
  }) };
}
const concerns = new Map<string, Fixture>(state === "empty" ? [] : [staffRoom(), attendance(), direct(), settled()].map(item => [item.detail.id, item]));
/** Messages the composer sent, for assertions. */
const sent: SendMessageInput[] = [];
(window as unknown as { concernSends: typeof sent }).concernSends = sent;
let inboxFailures = state === "error" ? 2 : 0;

const own = (fixture: Fixture) => fixture.detail.participants.find(person => person.userId === ME)!;
function entry({ detail, messages, pinned = false, updatedAt }: Fixture): ConcernInboxEntry {
  const last = messages.at(-1);
  const read = own({ detail, messages, updatedAt }).lastReadSeq;
  return {
    id: detail.id, academyId: ACADEMY, title: detail.title, status: detail.status, updatedAt, muted: detail.muted, lastReadSeq: read, pinned, direct: detail.direct, createdAt: detail.createdAt,
    unread: messages.filter(item => item.seq > read && item.authorId !== ME).length, unreadMentions: 0,
    participants: detail.participants.map(({ userId, name, avatarPath }) => ({ userId, name, avatarPath })),
    last: last ? { seq: last.seq, authorId: last.authorId, authorName: last.authorName, body: last.body, deleted: false, createdAt: last.createdAt, media: null, authorAvatarPath: null, replyToName: null, mentions: [], readerCount: 0, readers: [] } : null,
  };
}
const never = () => new Promise<never>(() => {});
type Rpc = { data: unknown; error: { code?: string; message: string } | null };
const ok = (data: unknown): Rpc => ({ data, error: null });

/** The participant-scoped reads the concern queries make through the browser Supabase client. */
export async function concernRpc(name: string, input: Record<string, unknown>): Promise<Rpc> {
  const fixture = concerns.get(String(input.p_concern_id));
  switch (name) {
    case "concern_inbox": {
      if (state === "loading") return never();
      if (inboxFailures > 0) { inboxFailures -= 1; return { data: null, error: { code: "PGRST000", message: "Service unavailable" } }; }
      const status = input.p_status ?? null;
      const list = [...concerns.values()].filter(item => status === "direct" ? item.detail.direct
        : status === "settled" ? item.detail.status === "settled" : status === "ongoing" ? item.detail.status === "ongoing" && !item.detail.direct : true);
      return ok({ hasMore: false, concerns: list.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt.localeCompare(a.updatedAt)).map(entry) });
    }
    case "concern_unread": {
      const entries = [...concerns.values()].map(entry);
      return ok({ concerns: entries.filter(item => item.unread > 0).length, messages: entries.reduce((sum, item) => sum + item.unread, 0), mentions: 0 });
    }
    case "concern_detail": return fixture ? ok(fixture.detail) : { data: null, error: { code: "42501", message: "forbidden" } };
    case "concern_messages_page": return ok({ messages: fixture?.messages ?? [], hasMore: false, cursor: fixture?.messages.at(-1)?.revision ?? 0 });
    case "concern_message_changes": return ok({ messages: [], hasMore: false, cursor: Number(input.p_after_revision ?? 0) });
    case "concern_history": case "concern_links": case "concern_link_candidates": case "search_concerns": return ok([]);
    case "concern_record_search": return ok({ items: [], hasMore: false });
    case "set_concern_focus": return ok(null);
    default: return { data: null, error: { message: `Preview has no ${name}` } };
  }
}

export async function sendConcernMessage(input: SendMessageInput) {
  const fixture = concerns.get(input.concernId)!;
  sent.push(input);
  const next = message(input.concernId, ME, 0, input.body ?? "", { id: input.messageId, mentions: input.mentions ?? [] });
  fixture.messages.push(next);
  fixture.updatedAt = next.createdAt;
  fixture.detail = { ...fixture.detail, lastSeq: next.seq, participants: fixture.detail.participants.map(person => person.userId === ME ? { ...person, lastReadSeq: next.seq } : person) };
  return { ok: true as const, message: next };
}
export async function markConcernRead({ concernId, seq: read }: { concernId: string; seq: number }) {
  const fixture = concerns.get(concernId);
  if (fixture) fixture.detail = { ...fixture.detail, participants: fixture.detail.participants.map(person => person.userId === ME ? { ...person, lastReadSeq: Math.max(person.lastReadSeq, read) } : person) };
  return { ok: true as const, lastReadSeq: read, readAt: minutes(0) };
}
const refuse = async () => ({ ok: false as const, code: "not_permitted" as const, message: "Preview only. Changes are not saved." });
export const createConcern = refuse, startDirectConcern = refuse, editConcernMessage = refuse, deleteConcernMessage = refuse, setConcernReaction = refuse,
  addConcernParticipants = refuse, removeConcernParticipant = refuse, settleConcern = refuse, reopenConcern = refuse, renameConcern = refuse,
  recoverConcern = refuse, setConcernMuted = refuse, linkConcernEntity = refuse, unlinkConcernEntity = refuse, updateConcernLinks = refuse;
