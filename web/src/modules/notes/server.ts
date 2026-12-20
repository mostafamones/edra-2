import "@tanstack/react-start/server-only";
import type { z } from "zod";
import { cookieAuthority, type Authority } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";
import { saveInput, students, staffNotes, sharedNotes, type NoteSource } from "./model";

async function caller() {
  const user = await cookieAuthority();
  if (!user) throw new Error("Sign in again.");
  return user.db;
}

export type NoteFailure = "forbidden" | "invalid_note" | "invalid_subject" | "invalid_records" | "note_conflict" | "unavailable";
const FAILURES: NoteFailure[] = ["forbidden", "invalid_note", "invalid_subject", "invalid_records", "note_conflict"];

/** Saves a note as the caller. The note id is its idempotency key: an identical retry succeeds, a different one conflicts. */
export async function writeNote(value: z.infer<typeof saveInput>, authority?: Authority): Promise<NoteFailure | null> {
  const { academyId, id, note } = saveInput.parse(value);
  const db = authority?.db ?? await caller();
  const result = await db.rpc("save_academic_note", { p_academy_id: academyId, p_id: id, p_note: note });
  if (!result.error && result.data === id) return null;
  return failure(result.error);
}

/** A failed read keeps its web message and carries the database code for bearer clients. */
export class NoteReadError extends Error {
  constructor(message: string, readonly code: NoteFailure) { super(message); }
}
const failure = (error: { message?: string } | null) => FAILURES.find(code => code === error?.message) ?? "unavailable";

const MESSAGES: Partial<Record<NoteFailure, string>> = {
  invalid_records: "Check the attached records and try again.",
  invalid_subject: "Choose an active student or session in the open year.",
};

export async function saveNote(value: z.infer<typeof saveInput>, authority?: Authority) {
  const failure = await writeNote(value, authority);
  return failure && (MESSAGES[failure] ?? "Couldn’t save the note. Try again.");
}

export async function findStudents(input: { academyId: string; search: string; id?: string; offset: number }, authority?: Authority) {
  const result = await (authority?.db ?? await caller()).rpc("academic_note_students", {
    p_academy_id: input.academyId, p_search: input.search, p_id: input.id, p_offset: input.offset,
  });
  if (result.error) throw new NoteReadError("Couldn’t load students.", failure(result.error));
  return students.parse(result.data);
}

export async function readNotes(input: NoteSource, offset: number, authority?: Authority) {
  const result = input.kind === "report"
    ? await (await createClient()).rpc("parent_academic_notes", { p_token: input.token, p_offset: offset })
    : input.kind === "portal"
      ? await (authority?.db ?? await caller()).rpc("my_academic_notes", { p_academy_id: input.academyId, p_offset: offset })
      : await (authority?.db ?? await caller()).rpc("staff_academic_notes", {
          p_academy_id: input.academyId, p_id: input.id, p_kind: input.kind, p_offset: offset,
        });
  if (result.error || !result.data) throw new NoteReadError("Couldn’t load notes.", result.error ? failure(result.error) : "invalid_subject");
  return ["report", "portal", "preview"].includes(input.kind)
    ? sharedNotes.parse(result.data) : staffNotes.parse(result.data);
}

export async function deleteNote({ academyId, id }: { academyId: string; id: string }) {
  const { data, error } = await (await caller()).rpc("delete_academic_note", { p_academy_id: academyId, p_id: id });
  return !error && data === true;
}
