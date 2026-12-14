// Entirely synthetic Concerns data for the local preview harness and its tests. Fictional people, no avatars (initials
// only), no real academy. Times are placed relative to `now` so time breaks, "today" labels and the five-minute edit
// window behave as they would in use. Nothing here is shipped in the app bundle.

export const FIXTURE_ACADEMY = '00000000-0000-4000-8000-00000000f1c5'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

export const PEOPLE = {
  me: { user_id: id(1), name: 'Yara Mansour', avatar_url: null, role: 'admin' },
  omar: { user_id: id(2), name: 'Omar Hassan', avatar_url: null, role: 'teacher' },
  laila: { user_id: id(3), name: 'Laila Fathy', avatar_url: null, role: 'teacher' },
  karim: { user_id: id(4), name: 'Karim Nabil', avatar_url: null, role: 'assistant' },
  salma: { user_id: id(5), name: 'Salma Youssef', avatar_url: null, role: 'head_admin' },
  hany: { user_id: id(6), name: 'Hany Adel', avatar_url: null, role: 'teacher' },
} as const
type Who = keyof typeof PEOPLE

export type WireAttachment = { id: string; name: string; content_type: string; bytes: number; kind: 'file' | 'voice'; duration_seconds: number | null }
export type WireMessage = {
  id: string; seq: number; revision: number; author_id: string; author_name: string | null; body: string | null; mentions: string[]
  created_at: string; edited_at: string | null; deleted_at: string | null
  reply_to: { id: string; author_id: string; author_name: string | null; body: string | null; deleted: boolean; media: { count: number; voice: boolean } | null } | null
  reactions: { emoji: string; user_ids: string[] }[]
  attachments: WireAttachment[]
}
export type WireParticipant = { user_id: string; name: string | null; avatar_url: string | null; suspended: boolean; last_read_seq: number; read_at: string | null }
export type WireConcern = {
  id: string; title: string; status: 'ongoing' | 'settled'; created_at: string; created_by: string; outcome: string | null
  settled_at: string | null; settled_by_name: string | null; muted: boolean; version: number; can_manage: boolean; direct: boolean; pinned: boolean
  participants: WireParticipant[]
  messages: WireMessage[]
  history: { id: string; kind: string; occurred_at: string; actor_name: string | null; subject_name: string | null; note: string | null }[]
}

/** The synthetic voice note bundled with the preview (a generated tone sequence, no speech). */
export const SAMPLE_VOICE = { id: id(900), seconds: 14 }
/** Synthetic files bundled with the preview (a drawn seating plan and a one-page timetable). */
export const SAMPLE_IMAGE = { id: id(802) }
export const SAMPLE_PDF = { id: id(801) }

const mention = (who: Who) => `<@${PEOPLE[who].user_id}>`

type Draft = {
  who: Who; at: number; body?: string | null; mentions?: Who[]; reply?: number; reactions?: [string, Who[]][]
  attachments?: WireAttachment[]; edited?: boolean; deleted?: boolean
}

/** Builds wire messages in order: `at` is minutes before `now`; `reply` is the index of an earlier draft. */
function thread(base: number, now: number, drafts: Draft[]): WireMessage[] {
  const out: WireMessage[] = []
  drafts.forEach((d, i) => {
    const author = PEOPLE[d.who]
    const target = d.reply === undefined ? null : out[d.reply]!
    const created = new Date(now - d.at * 60_000).toISOString()
    out.push({
      id: id(base + i + 1), seq: i + 1, revision: i + 1, author_id: author.user_id, author_name: author.name,
      body: d.deleted ? null : d.body ?? null, mentions: (d.mentions ?? []).map((w) => PEOPLE[w].user_id), created_at: created,
      edited_at: d.edited ? new Date(now - (d.at - 1) * 60_000).toISOString() : null, deleted_at: d.deleted ? created : null,
      reply_to: target && {
        id: target.id, author_id: target.author_id, author_name: target.author_name, body: target.body, deleted: !!target.deleted_at,
        media: target.attachments.length ? { count: target.attachments.length, voice: target.attachments.some((a) => a.kind === 'voice') } : null,
      },
      reactions: (d.reactions ?? []).map(([emoji, who]) => ({ emoji, user_ids: who.map((w) => PEOPLE[w].user_id) })),
      attachments: d.deleted ? [] : d.attachments ?? [],
    })
  })
  return out
}

const participant = (who: Who, lastReadSeq: number, now: number): WireParticipant => ({
  user_id: PEOPLE[who].user_id, name: PEOPLE[who].name, avatar_url: null, suspended: false, last_read_seq: lastReadSeq,
  read_at: lastReadSeq > 0 ? new Date(now - 5 * 60_000).toISOString() : null,
})

/** A fresh copy of every fixture conversation (the harness mutates its copy in memory only). */
export function fixtureConcerns(now = Date.now()): WireConcern[] {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  const concern = (n: number, title: string, extra: Partial<WireConcern> & Pick<WireConcern, 'participants' | 'messages'>): WireConcern => ({
    id: id(n), title, status: 'ongoing', created_at: ago(60 * 26), created_by: PEOPLE.salma.user_id, outcome: null, settled_at: null, settled_by_name: null,
    muted: false, version: 1, can_manage: true, direct: false, pinned: false,
    history: [{ id: id(n + 50), kind: 'created', occurred_at: ago(60 * 26), actor_name: PEOPLE.salma.name, subject_name: null, note: null }],
    ...extra,
  })

  const exam = thread(100, now, [
    { who: 'salma', at: 190, body: 'Morning all. The Grade 9 mock exams move to next week, Room 2 and Room 3.' },
    { who: 'salma', at: 189, body: 'Draft timetable attached.', attachments: [{ id: id(801), name: 'Grade 9 mock timetable.pdf', content_type: 'application/pdf', bytes: 716, kind: 'file', duration_seconds: null }] },
    { who: 'omar', at: 120, body: `${mention('salma')} Thursday clashes with the physics lab booking. Can Group B start at 11:00 instead?`, mentions: ['salma'], reply: 1 },
    { who: 'laila', at: 118, body: 'Same for my Thursday group.', reactions: [['👍', ['omar', 'salma']]] },
    { who: 'laila', at: 117, body: 'I can swap them to Wednesday afternoon if that helps the room plan.' },
    { who: 'karim', at: 80, body: null, attachments: [{ id: SAMPLE_VOICE.id, name: 'Voice note.ogg', content_type: 'audio/ogg', bytes: 448_044, kind: 'voice', duration_seconds: SAMPLE_VOICE.seconds }] },
    { who: 'omar', at: 60, body: 'Seating for Room 3.', attachments: [{ id: id(802), name: 'Room 3 seating.png', content_type: 'image/png', bytes: 1853, kind: 'file', duration_seconds: null }] },
    { who: 'me', at: 42, body: 'Room 3 is free from 11:00 on Thursday. I will hold it for Group B.', reply: 2, reactions: [['🙏', ['omar']], ['✅', ['salma', 'laila']]] },
    { who: 'me', at: 41, body: 'Done.' },
    { who: 'salma', at: 12, body: `Thanks. ${mention('me')} please share the final room list with the parents' coordinator once it is fixed.`, mentions: ['me'] },
    { who: 'omar', at: 9, body: 'Group B confirmed for 11:00.', reactions: [['❤️', ['me']]] },
    { who: 'karim', at: 4, body: 'I will print the seating plans tomorrow morning.' },
  ])

  const staff = thread(200, now, [
    { who: 'salma', at: 60 * 20, body: 'Reminder: staff meeting on Sunday at 08:30 in the library.' },
    { who: 'hany', at: 60 * 19, body: 'Noted, thanks.', reactions: [['👍', ['omar', 'laila', 'karim']]] },
    { who: 'omar', at: 35, body: 'The front gate code changes tonight. New code is on the noticeboard by reception.' },
    { who: 'laila', at: 20, body: 'Could whoever borrowed the extension cable from Room 1 return it today?', reactions: [['😂', ['karim']]] },
    { who: 'karim', at: 18, body: 'That was me, bringing it back now.', reply: 3 },
  ])

  const laila = thread(300, now, [
    { who: 'laila', at: 70, body: 'Hi Yara, do you have a minute today to go through the Grade 8 attendance list?' },
    { who: 'me', at: 66, body: 'Yes, after the second session.' },
    { who: 'me', at: 65, body: 'Around 12:30 in the office works for me.' },
    { who: 'laila', at: 7, body: 'Perfect, see you then.' },
    { who: 'laila', at: 6, body: 'I will bring the printed copy.' },
  ])

  const projector = thread(400, now, [
    { who: 'hany', at: 60 * 5, body: 'The projector in Room 3 keeps flickering after ten minutes.' },
    { who: 'me', at: 60 * 4, body: 'I logged it with maintenance. They will check it on Tuesday.' },
    { who: 'hany', at: 60 * 4 - 2, body: 'Thank you.' },
  ])

  const karim = thread(500, now, [
    { who: 'karim', at: 60 * 30, body: 'Can I leave at 15:00 on Thursday for an appointment?' },
    { who: 'me', at: 60 * 29, body: 'Yes, that is fine. Please hand over your last group to Omar.' },
  ])

  const pickup = thread(600, now, [
    { who: 'salma', at: 60 * 50, body: 'Parents keep arriving after 18:00 for the evening groups. Should we set a pickup rule?' },
    { who: 'omar', at: 60 * 49, body: 'A 15 minute grace period and then a call to the parent works well.' },
  ])

  const everyone = (['me', 'salma', 'omar', 'laila', 'karim', 'hany'] as Who[])
  return [
    concern(10, 'Staff room', {
      pinned: true, created_by: PEOPLE.salma.user_id, can_manage: true, messages: staff,
      participants: everyone.map((w) => participant(w, w === 'me' ? 3 : w === 'omar' ? 5 : w === 'salma' ? 2 : 4, now)),
    }),
    concern(20, 'Grade 9 mock exams', {
      messages: exam,
      participants: [participant('me', 8, now), participant('salma', 11, now), participant('omar', 10, now), participant('laila', 9, now), participant('karim', 11, now)],
    }),
    concern(30, 'Private', {
      direct: true, created_by: PEOPLE.laila.user_id, can_manage: false, messages: laila,
      participants: [participant('me', 3, now), participant('laila', 5, now)],
    }),
    concern(40, 'Room 3 projector', {
      created_by: PEOPLE.hany.user_id, messages: projector,
      participants: [participant('me', 3, now), participant('hany', 3, now), participant('salma', 1, now)],
    }),
    concern(50, 'Private', {
      direct: true, created_by: PEOPLE.karim.user_id, can_manage: false, messages: karim,
      participants: [participant('me', 2, now), participant('karim', 2, now)],
    }),
    concern(60, 'Evening pickup times', {
      status: 'settled', outcome: 'Agreed a 15 minute grace period, then the duty teacher calls the parent.', settled_at: ago(60 * 48),
      settled_by_name: PEOPLE.salma.name, version: 2, messages: pickup,
      participants: [participant('me', 2, now), participant('salma', 2, now), participant('omar', 2, now)],
      history: [
        { id: id(651), kind: 'created', occurred_at: ago(60 * 50), actor_name: PEOPLE.salma.name, subject_name: null, note: null },
        { id: id(652), kind: 'settled', occurred_at: ago(60 * 48), actor_name: PEOPLE.salma.name, subject_name: null, note: 'Agreed a 15 minute grace period, then the duty teacher calls the parent.' },
      ],
    }),
  ]
}
