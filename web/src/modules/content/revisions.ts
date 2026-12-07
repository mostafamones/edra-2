import { documentSchema, KIND_LABELS, type ContentDocument, type ContentItem } from "./types";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const NOUNS: Record<ContentItem["kind"], string> = { explanation: "video", answer: "answer video", document: "document", assessment: "assessment" };

/** A headline, the fields that changed, and their specifics (lines, then itemised material) kept behind a toggle. */
export type ChangeSummary = { headline: string; fields: string[]; lines: string[]; details: string[] };

/** "a video", "2 videos", or "3 materials" when the kinds are mixed. */
function countItems(items: ContentItem[]) {
  const kinds = new Set(items.map(item => item.kind));
  const noun = kinds.size === 1 ? NOUNS[items[0].kind] : "material";
  return items.length === 1 ? `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}` : plural(items.length, noun);
}

/** Whether two stored documents are the same; parsing puts keys in schema order, since jsonb reorders them. */
export function sameDocument(a: unknown, b: unknown) {
  const parse = (value: unknown) => { const parsed = documentSchema.safeParse(value); return parsed.success ? JSON.stringify(parsed.data) : undefined; };
  const left = parse(a);
  return left !== undefined && left === parse(b);
}

/** What changed from the previous document to the next one. An empty `headline` means nothing changed. */
export function revisionChanges(previous: ContentDocument | null, next: ContentDocument, names: ReadonlyMap<string, string> = new Map()): ChangeSummary {
  if (!previous) return { headline: `Published with ${plural(next.items.length, "material")}`, fields: next.items.length ? ["Material"] : [], lines: [], details: next.items.map(item => `${KIND_LABELS[item.kind]} “${item.title}”`) };
  const before = new Map(previous.items.map(item => [item.id, item]));
  const after = new Map(next.items.map(item => [item.id, item]));
  const added = next.items.filter(item => !before.has(item.id));
  const removed = previous.items.filter(item => !after.has(item.id));
  const renamed = next.items.flatMap(item => { const old = before.get(item.id); return old && old.title !== item.title ? [{ item, from: old.title }] : []; });
  const kept = (items: ContentItem[], other: Map<string, unknown>) => items.filter(item => other.has(item.id)).map(item => item.id).join();
  const reordered = kept(previous.items, after) !== kept(next.items, before);
  const title = previous.title !== next.title, description = previous.description !== next.description;
  const access = previous.accessDays !== next.accessDays;
  const type = (previous.typeId ?? null) !== (next.typeId ?? null), field = (previous.fieldId ?? null) !== (next.fieldId ?? null);
  // Removed catalog entries no longer have a name to show.
  const named = (id: string | undefined) => id ? `“${names.get(id) ?? "Unavailable"}”` : "none";
  const oldCoupon = previous.couponTypeId ?? null, newCoupon = next.couponTypeId ?? null;
  const coupon = oldCoupon === newCoupon ? null : !newCoupon ? "removed" : oldCoupon ? "changed" : "required";
  const key = (r: NonNullable<ContentDocument["prerequisites"]>[number]) => `${r.lessonId}:${r.kind}:${r.assessmentId}`;
  const oldRequired = new Set((previous.prerequisites ?? []).map(key)), newRequired = new Set((next.prerequisites ?? []).map(key));
  const requiredAdded = [...newRequired].filter(k => !oldRequired.has(k)).length, requiredRemoved = [...oldRequired].filter(k => !newRequired.has(k)).length;

  // Ordered by how much each change matters to a reader of the history.
  const phrases = [
    added.length && `Added ${countItems(added)}`,
    removed.length && `Removed ${countItems(removed)}`,
    title && "Renamed the lesson",
    renamed.length && `Renamed ${countItems(renamed.map(r => r.item))}`,
    type && (next.typeId ? `Set the type to ${named(next.typeId)}` : "Removed the type"),
    field && (next.fieldId ? `Set the field to ${named(next.fieldId)}` : "Removed the field"),
    access && `Changed access to ${plural(next.accessDays, "day")}`,
    coupon && { required: "Required a coupon", removed: "Removed the coupon", changed: "Changed the coupon type" }[coupon],
    (requiredAdded || requiredRemoved) && "Updated required submissions",
    reordered && "Reordered the material",
    description && "Updated the description",
  ].filter((phrase): phrase is string => Boolean(phrase));
  const lower = (phrase: string) => phrase[0].toLowerCase() + phrase.slice(1);
  const headline = phrases.length <= 2 ? phrases.map((p, i) => i ? lower(p) : p).join(" and ") : `${phrases[0]}, ${lower(phrases[1])} and more`;

  const fields = [
    title && "Title", description && "Description", (added.length || removed.length || renamed.length || reordered) && "Material",
    type && "Type", field && "Field", access && "Access", coupon && "Coupon", (requiredAdded || requiredRemoved) && "Requirements",
  ].filter((field): field is string => Boolean(field));
  const lines = [
    title && `Title “${previous.title}” → “${next.title}”`,
    description && "Description updated",
    reordered && "Reordered",
    type && `Type ${named(previous.typeId)} → ${named(next.typeId)}`,
    field && `Field ${named(previous.fieldId)} → ${named(next.fieldId)}`,
    access && `Access ${previous.accessDays} → ${plural(next.accessDays, "day")}`,
    coupon && `Coupon ${coupon}`,
    requiredAdded && `+${plural(requiredAdded, "required submission")}`,
    requiredRemoved && `−${plural(requiredRemoved, "required submission")}`,
  ].filter((line): line is string => Boolean(line));

  const details = [
    ...added.map(item => `Added ${NOUNS[item.kind]} “${item.title}”`),
    ...removed.map(item => `Removed ${NOUNS[item.kind]} “${item.title}”`),
    ...renamed.map(({ item, from }) => `Renamed ${NOUNS[item.kind]} “${from}” → “${item.title}”`),
  ];
  return { headline, fields, lines, details };
}

type Event<B> = { document: unknown; at: string; by: B };
type Author = { id: string } | null;
export type HistoryEntry<B> = { key: string; kind: "published" | "draft"; at: string; creators: B[]; saves: number; summary: ChangeSummary | null; version: boolean; scheduled: boolean };

/**
 * One timeline, newest first. A publication owns the draft saves made since the previous publication, so a lesson
 * sent for review is one event: the people who saved the drafts created it. Saves newer than the latest publication form a leading draft entry,
 * left out when they end where the publication is (edits that were undone). A draft kept as a version starts its own entry the same way.
 */
export function historyEntries<B extends Author>(drafts: (Event<B> & { kind: "created" | "saved" | "version" })[], revisions: (Event<B> & { revision: number; savedAt?: string })[], names?: ReadonlyMap<string, string>): HistoryEntry<B>[] {
  // A save-and-publish stores its draft and publication in one transaction; the publication sorts first.
  // A scheduled publication sits on the version it published, so saves made after that version stay the working draft.
  const place = (event: { at: string; savedAt?: string }) => event.savedAt ?? event.at;
  const events = [...revisions.map(r => ({ ...r, kind: "published" as const, origin: null })), ...drafts.map(d => ({ ...d, origin: d.kind, kind: "draft" as const }))]
    .sort((a, b) => place(b).localeCompare(place(a)) || (a.kind === b.kind ? 0 : a.kind === "published" ? -1 : 1));
  const groups: (typeof events)[] = [];
  for (const event of events) {
    if (event.kind === "published" || event.origin === "version" || !groups.length) groups.push([event]); else groups.at(-1)!.push(event);
  }
  const parse = (value: unknown) => { const parsed = documentSchema.safeParse(value); return parsed.success ? parsed.data : undefined; };
  const only = (headline: string): ChangeSummary => ({ headline, fields: [], lines: [], details: [] });
  const unique = (people: B[]) => [...new Map(people.map(person => [person?.id ?? null, person])).values()];
  if (groups[0]?.[0].kind === "draft" && groups[0][0].origin !== "version" && groups[1] && sameDocument(groups[0][0].document, groups[1][0].document)) groups.shift();
  return groups.map((group, index) => {
    const newest = group[0], saves = group.filter(e => e.kind === "draft");
    const before = groups[index + 1]?.[0];
    const current = parse(newest.document), previous = before ? parse(before.document) : null;
    let summary: ChangeSummary | null = null;
    // A document, or its predecessor, that no longer parses cannot be compared.
    if (current && previous !== undefined) {
      if (previous) {
        summary = revisionChanges(previous, current, names);
        if (!summary.headline) summary = only(newest.kind === "published" ? before?.origin === "version" ? "Published the saved draft" : "Republished without changes" : "No changes since the last version");
      } else if (newest.kind === "published") summary = revisionChanges(null, current, names);
      else if (saves.at(-1)?.origin === "created") {
        // The creation snapshot is the starting point of a draft that has never been published.
        const created = parse(saves.at(-1)!.document);
        const changes = created && saves.length > 1 ? revisionChanges(created, current, names) : only("");
        summary = created ? { ...changes, headline: (newest.origin === "version" && changes.headline) || "Created the lesson" } : null;
      } else summary = only("Updated the draft");
    }
    // Publications from before drafts were recorded have no saves; their publisher is the only known creator.
    const creators = unique(saves.length ? saves.map(e => e.by) : [newest.by]);
    return { key: newest.kind === "published" ? `revision-${newest.revision}` : `draft-${index}`, kind: newest.kind, at: newest.at, creators, saves: saves.length, summary, version: newest.origin === "version", scheduled: newest.kind === "published" && !!newest.savedAt };
  });
}

/** "Today, 3:21 AM", "Yesterday, 12:10 AM" or "Oct 23, 3:21 AM"; the year only when asked for. */
export function historyTime(at: string, now: Date, withYear: boolean) {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) })}, ${time}`;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function timeAgo(at: string, now: Date) {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000);
  const ago = new Intl.RelativeTimeFormat("en", { numeric: "always" });
  if (minutes < 1) return "just now";
  if (minutes < 60) return ago.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return ago.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 30) return ago.format(-days, "day");
  return days < 365 ? ago.format(-Math.floor(days / 30), "month") : ago.format(-Math.floor(days / 365), "year");
}
