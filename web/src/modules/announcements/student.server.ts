import "@tanstack/react-start/server-only";

import { z } from "zod";

import { listMyStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";

import { readNotes } from "@/modules/notes/server";
import { announcementFailure } from "./errors";
import { listMyAnnouncements, openMyAnnouncement, setMyReaction } from "./server";
import { cursorSchema, emojiSchema, type NoteItem } from "./validation";

/**
 * The student's announcements across connected academies. Academy slugs from the browser only select which of the
 * caller's own connected academies to read; each academy is read independently by the database as the student, so
 * one failure leaves the others usable.
 */
const connected = async (slug: string) => (await listMyStudentAcademies()).find((academy) => academy.slug === slug) ?? null;

export type StudentNoteGroup = {
  academy: { id: string; slug: string; name: string };
  academic?: Awaited<ReturnType<typeof readNotes>> | null;
  items: (NoteItem & { academySlug: string })[] | null;
  unread: number;
  next: z.infer<typeof cursorSchema>;
};

const listInput = z.object({ academy: z.string().max(100).nullable().default(null), cursor: cursorSchema.default(null) });
export async function loadStudentNotes(value: unknown, includeAcademic = false): Promise<{ groups: StudentNoteGroup[] }> {
  const input = listInput.safeParse(value);
  const filter = input.success ? input.data.academy : null;
  const academies = (await listMyStudentAcademies()).filter((academy: StudentAcademyLink) =>
    academy.access !== "no_current_year" && (!filter || academy.slug === filter));
  const size = 20;
  const groups = await Promise.all(academies.map(async (academy): Promise<StudentNoteGroup> => {
    const [result, academic] = await Promise.all([
      listMyAnnouncements({ academyId: academy.id, cursor: filter && input.success ? input.data.cursor : null, limit: size }),
      includeAcademic ? readNotes({ kind: "portal", academyId: academy.id }, 0).catch(() => null) : undefined,
    ]);
    const tag = { id: academy.id, slug: academy.slug, name: academy.name };
    if (!result.ok) return { academy: tag, academic, items: result.code === "student_unavailable" ? [] : null, unread: 0, next: null };
    const items = result.data.items.map((item) => ({ ...item, academySlug: academy.slug }));
    const last = items.at(-1);
    return { academy: tag, academic, items, unread: result.data.unread ?? 0, next: items.length === size && last ? { before: last.publishedAt, beforeId: last.id } : null };
  }));
  return { groups };
}

export async function openStudentNote(value: unknown) {
  const input = z.object({ academySlug: z.string().max(100), id: z.guid() }).safeParse(value);
  if (!input.success) return { ok: true as const, data: { state: "unavailable" as const } };
  const academy = await connected(input.data.academySlug);
  if (!academy) return { ok: true as const, data: { state: "unavailable" as const } };
  return openMyAnnouncement({ academyId: academy.id, id: input.data.id });
}

export async function reactStudentNote(value: unknown) {
  const input = z.object({ academySlug: z.string().max(100), id: z.guid(), emoji: emojiSchema.nullable() }).safeParse(value);
  if (!input.success) return announcementFailure("validation");
  const academy = await connected(input.data.academySlug);
  if (!academy) return announcementFailure("not_found");
  return setMyReaction({ academyId: academy.id, id: input.data.id, emoji: input.data.emoji });
}

/** Unread announcements across connected academies, for the Notifications entry. */
export async function studentUnread() {
  const { groups } = await loadStudentNotes({});
  return groups.reduce((total, group) => total + group.unread, 0);
}
