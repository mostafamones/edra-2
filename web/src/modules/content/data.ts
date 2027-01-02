import "@tanstack/react-start/server-only";
import { z } from "zod";
import { knownArtworkId } from "@/lib/artwork/schema";
import { cookieAuthority, type Authority } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { isAcademyManager } from "@/modules/academies/roles";
import { readOfferingTrackLabels } from "@/modules/academies/structure";
import { documentSchema, type ContentLesson, type ContentResult } from "./types";
import { lessonInheritedArtwork, type CurriculumPlacement, type CurriculumSection } from "./curriculum";

/** Return safe action errors explicitly; Next.js hides thrown server errors in production. */
export async function contentResult<T>(run: () => Promise<T>): Promise<ContentResult<T>> {
  try { return { ok: true, value: await run() }; }
  catch (error) { return { ok: false, message: error instanceof z.ZodError ? "Check the fields and try again." : error instanceof Error ? error.message : "Could not complete this change. Please retry." }; }
}

/** The signed-in caller (cookie authority), or `authority` when given (the bearer API's token authority). */
export async function contentCaller(academyId: string, authority?: Authority | null) {
  return contentCallerAs(authority === undefined ? await cookieAuthority() : authority, academyId);
}

/** `contentCaller` for an explicit caller (the bearer API's token authority). */
export async function contentCallerAs(caller: Authority | null, academyId: string) {
  if (!z.guid().safeParse(academyId).success) throw new Error("Invalid academy.");
  if (!caller) throw new Error("Sign in to continue.");
  const member = await academyMember(academyId, caller);
  if (!member) throw new Error("You no longer have access to this academy.");
  return { ...caller, manager: isAcademyManager(member.role) };
}
const MESSAGES: Record<string, string> = {
    coupon_type_mismatch: "Choose a coupon type from this lesson’s academic scope.",
    invalid_prerequisite: "Choose assignments or exams from another published lesson in this academic scope.",
    prerequisite_cycle: "These prerequisites would create a circular dependency.",
    asset_in_use: "This video is still used by a saved draft or published history. Remove it from drafts and save first. Published videos must be preserved.", asset_deleting: "This video is being permanently deleted and cannot be attached.",
    forbidden: "You do not have permission to make this change.", content_conflict: "Someone changed this lesson. Reload it before saving again.", year_closed: "This academic year is closed. Its content is read-only.", archived: "Restore this lesson before editing it.", explanation_required: "Add at least one ready explanation video before publishing.", assets_not_ready: "Wait until every attached upload is ready before publishing.", incompatible_assessment: "The assessment must belong to this academy/year and fit the entire program audience.", assessment_already_attached: "This assessment already belongs to another lesson. Copy it instead.", attachment_locked: "This assessment has recorded work and cannot be detached or moved.", published_source_required: "Choose a published lesson to copy.", answer_requires_assessment: "Attach the assessment before adding its answer video.", invalid_asset: "This file is not available to this lesson.", invalid_attachment: "Attach documents directly under an explanation video.", validation: "Check the lesson fields and materials.",
    curriculum_conflict: "Someone changed this curriculum. It has been reloaded.", curriculum_cycle: "A section can't move inside itself.",
    field_name_taken: "That name is already in use here.", field_retired: "This entry is retired. Refresh and try again.", invalid_field_option: "Choose an option from this academy’s fields.", field_option_retired: "That option is retired. Choose another one.", invalid_lesson_type: "Choose a type from this academy.", lesson_type_retired: "That type is retired. Choose another one.", invalid_lesson_field: "Choose a field from this academy.", lesson_field_retired: "That field is retired. Choose another one.", not_found: "This item no longer exists. Refresh and try again.",
    confirmation_required: "Save a version before scheduling.", nothing_to_publish: "Nothing has changed since the live version.", schedule_in_past: "Choose a future time.", schedule_conflict: "This schedule changed. Review it and try again.", scheduler_authority_lost: "The manager who scheduled this no longer has publishing permission. Reschedule it.", retries_exhausted: "Publication kept failing. Reschedule it or publish now.", publication_failed: "Publication failed. Reschedule it or publish now.",
};
export const contentMessage = (code: string) => MESSAGES[code] ?? "Could not complete this change. Please retry.";
export function contentError(error: { message?: string } | null) {
  if (error) throw new Error(contentMessage(error.message ?? ""));
}
/**
 * The academy's content workspace. `scope.year` (the bearer catalog) reads only one academic year's programs, lessons,
 * sections and placements — the requested year, else the newest open one, else the newest — instead of every year;
 * the years list and the academy-wide reference data are the same either way. Same RLS client and queries otherwise.
 */
export async function readContentWorkspace(academyId: string, authority?: Authority | null, scope?: { year: string | null }) {
  const { db, userId, manager } = await contentCaller(academyId, authority);
  const yearsPromise = db.from("academic_years").select("id,start_year,closed_at").eq("academy_id", academyId).order("start_year", { ascending: false });
  const readPrograms = (yearId?: string) => fetchAllPages((from, to) => {
    const query = db.from("content_programs").select("*").eq("academy_id", academyId);
    return (yearId ? query.eq("academic_year_id", yearId) : query).order("id").range(from, to);
  });
  // Start academy-wide metadata reads immediately in parallel with years/programs to avoid a serial wave.
  const metadataPromise = Promise.all([
    db.from("academy_levels").select("level_id,sort_order").eq("academy_id", academyId).is("stopped_at", null).order("sort_order"),
    db.from("academy_tracks").select("id,level_id,name,retired_at").eq("academy_id", academyId),
    db.from("global_levels").select("id,name"),
    readOfferingTrackLabels(academyId, db),
    fetchAllPages((from, to) => db.from("content_lesson_labels").select("lesson_id,label_id").eq("academy_id", academyId).order("lesson_id").order("label_id").range(from, to)),
    manager ? fetchAllPages((from, to) => db.from("content_publication_schedules").select("lesson_id,state,scheduled_for").eq("academy_id", academyId).in("state", ["pending", "stopped"]).order("lesson_id").range(from, to)) : Promise.resolve([]),
  ]);
  let programIds: string[] | null = null;
  let programs: Awaited<ReturnType<typeof readPrograms>> = [];
  let yearsResult: Awaited<typeof yearsPromise>;
  if (scope) {
    yearsResult = await yearsPromise;
    contentError(yearsResult.error);
    const all = yearsResult.data ?? [];
    const chosen = scope.year ? all.find((y) => y.id === scope.year) : all.find((y) => !y.closed_at) ?? all[0];
    programs = chosen ? await readPrograms(chosen.id) : [];
    programIds = programs.map((p) => p.id);
  } else {
    // Read revisions before placements so a concurrent move always invalidates the displayed revision.
    [programs, yearsResult] = await Promise.all([readPrograms(), yearsPromise]);
  }
  // Scoped reads filter by the year's programs (none: nothing to read).
  const inPrograms = <Q extends { in: (column: string, values: string[]) => Q }>(query: Q) => (programIds ? query.in("program_id", programIds.length ? programIds : ["00000000-0000-0000-0000-000000000000"]) : query);
  const [lessons, sections, placements, [levels, tracks, names, trackYearLabels, lessonLabels, openSchedules]] = await Promise.all([
    fetchAllPages((from, to) => inPrograms(db.from("content_lessons").select("*").eq("academy_id", academyId)).order("updated_at", { ascending: false }).order("id").range(from, to)),
    fetchAllPages((from, to) => inPrograms(db.from("content_curriculum_sections").select("id,program_id,name,require_lesson_order,created_by,artwork,artwork_color").eq("academy_id", academyId)).order("id").range(from, to)),
    fetchAllPages((from, to) => inPrograms(db.from("content_curriculum_placements").select("program_id,lesson_id,section_id,parent_section_id,position,optional_review").eq("academy_id", academyId))
      .order("program_id").order("parent_section_id").order("position").range(from, to)),
    metadataPromise,
  ]);
  const years = yearsResult;
  for (const response of [years, levels, tracks, names]) contentError(response.error);
  const schedules: Record<string, { state: string; scheduledFor: string }> = {};
  for (const { lesson_id, state, scheduled_for } of openSchedules) schedules[lesson_id] = { state, scheduledFor: scheduled_for };
  const labelIds: Record<string, string[]> = {};
  for (const { lesson_id, label_id } of lessonLabels) (labelIds[lesson_id] ??= []).push(label_id);
  const offered = new Set((levels.data ?? []).map(level => level.level_id));
  const historicalTracks = (tracks.data ?? []).map(({ id, level_id, name }) => ({ id, level_id, name }));
  const availableTracks = (tracks.data ?? []).filter((track) => track.retired_at === null && offered.has(track.level_id)).map(({ id, level_id, name }) => ({ id, level_id, name }));
  return { lessons: lessons.map(u => ({ ...u, draft: documentSchema.parse(u.draft) })) as ContentLesson[], programs, years: years.data ?? [], levels: levels.data ?? [],
    tracks: availableTracks, historicalTracks, trackYearLabels,
    levelNames: Object.fromEntries((names.data ?? []).map(l => [l.id, l.name])) as Record<string, string>, labelIds, schedules, userId, manager,
    sections: sections as CurriculumSection[], placements: placements as CurriculumPlacement[] };
}
export type ContentWorkspace = Awaited<ReturnType<typeof readContentWorkspace>>;
export async function readContentLesson(academyId: string, lessonId: string, authority?: Authority | null) {
  z.guid().parse(lessonId);
  const { db, userId, manager } = await contentCaller(academyId, authority);
  const { data: lesson, error } = await db.from("content_lessons").select("*").eq("academy_id", academyId).eq("id", lessonId).single();
  contentError(error);
  if (!lesson) throw new Error("Lesson not found.");
  const document = documentSchema.parse(lesson.draft);
  const referencedAssets = [...new Set(document.items.flatMap(item => item.assetId ? [item.assetId] : []))];
  const [program, assets, feedback, revisions, labels, placements, sections, levelsRes, tracksRes, historicalLabels] = await Promise.all([
    db.from("content_programs").select("*,academic_years(start_year,closed_at)").eq("id", lesson.program_id).single(),
    fetchAllPages((from, to) => db.from("content_assets").select("*").eq("academy_id", academyId)
      .or(`lesson_id.eq.${lessonId}${referencedAssets.length ? `,id.in.(${referencedAssets.join(",")})` : ""}`).order("created_at").order("id").range(from, to)),
    db.from("content_feedback").select("*").eq("academy_id", academyId).eq("lesson_id", lessonId).order("created_at"), db.from("content_revisions").select("revision,document,published_at").eq("academy_id", academyId).eq("lesson_id", lessonId).order("revision", { ascending: false }),
    db.from("content_lesson_labels").select("label_id").eq("academy_id", academyId).eq("lesson_id", lessonId),
    // The program's tree, for the artwork the lesson follows from its sections.
    fetchAllPages((from, to) => db.from("content_curriculum_placements").select("program_id,lesson_id,section_id,parent_section_id,position,optional_review").eq("program_id", lesson.program_id).order("position").range(from, to)),
    fetchAllPages((from, to) => db.from("content_curriculum_sections").select("id,program_id,name,require_lesson_order,created_by,artwork,artwork_color").eq("program_id", lesson.program_id).order("id").range(from, to)),
    // Fetch small lookup tables in parallel with program/assets to eliminate the trailing serial wave.
    db.from("global_levels").select("id,name"),
    db.from("academy_tracks").select("id,name").eq("academy_id", academyId),
    readOfferingTrackLabels(academyId, db),
  ]);
  for (const response of [program, feedback, revisions, labels, levelsRes, tracksRes]) contentError(response.error);
  const inheritedArtwork = lessonInheritedArtwork(lessonId, placements as CurriculumPlacement[], sections as CurriculumSection[], artwork => !!knownArtworkId(artwork));
  const levelName = (levelsRes.data ?? []).find((l) => l.id === program.data!.level_id)?.name;
  const currentTrackName = program.data!.track_id ? (tracksRes.data ?? []).find((t) => t.id === program.data!.track_id)?.name : undefined;
  const trackName = historicalLabels.find(label => label.track_id === program.data!.track_id && label.academic_year_id === program.data!.academic_year_id)?.name ?? currentTrackName;
  const programLabel = `${levelName ?? program.data!.level_id}${trackName ? ` · ${trackName}` : " · All tracks"}`;
  return { lesson: { ...lesson, draft: document } as ContentLesson, program: program.data!, programLabel, assets, feedback: feedback.data ?? [], revisions: revisions.data ?? [], labelIds: (labels.data ?? []).map(label => label.label_id), inheritedArtwork, userId, manager };
}
export type ContentDetail = Awaited<ReturnType<typeof readContentLesson>>;

/** Reuse needs only each published lesson's latest snapshot, not its assets, feedback or older revisions. */
export async function readReuseSources(academyId: string, lessonId: string) {
  z.guid().parse(lessonId);
  const { db } = await contentCaller(academyId);
  const lessons = await fetchAllPages((from, to) => db.from("content_lessons")
    .select("id,title:draft->>title,revisions:content_revisions!content_revisions_academy_id_lesson_id_fkey(document)")
    .eq("academy_id", academyId).eq("state", "published").neq("id", lessonId)
    .order("updated_at", { ascending: false }).order("id")
    .order("revision", { referencedTable: "revisions", ascending: false })
    .limit(1, { referencedTable: "revisions" }).range(from, to));
  return lessons.flatMap(lesson => {
    const snapshot = lesson.revisions[0];
    if (!snapshot) return [];
    const document = documentSchema.parse(snapshot.document);
    return [{ id: lesson.id, title: lesson.title ?? document.title, items: document.items }];
  });
}

/** Stored drafts and publications of one lesson, newest first, with the names of who wrote them. */
export async function readLessonHistory(academyId: string, lessonId: string, authority?: Authority | null) {
  z.guid().parse(lessonId);
  const { db } = await contentCaller(academyId, authority);
  // shortcut: only the latest 200 draft saves are shown; page the query if lessons outgrow that.
  const [drafts, revisions, candidates] = await Promise.all([
    db.from("content_drafts").select("id,kind,document,saved_by,saved_at").eq("academy_id", academyId).eq("lesson_id", lessonId).order("saved_at", { ascending: false }).order("id", { ascending: false }).limit(200),
    db.from("content_revisions").select("revision,document,published_by,published_at,candidate_id").eq("academy_id", academyId).eq("lesson_id", lessonId).order("revision", { ascending: false }),
    db.from("content_publication_candidates").select("id,confirmed_at").eq("academy_id", academyId).eq("lesson_id", lessonId),
  ]);
  contentError(drafts.error); contentError(revisions.error); contentError(candidates.error);
  const savedAt = new Map((candidates.data ?? []).map(c => [c.id, c.confirmed_at]));
  const ids = [...new Set([...(drafts.data ?? []).flatMap(d => d.saved_by ? [d.saved_by] : []), ...(revisions.data ?? []).map(r => r.published_by)])];
  // Profiles are readable for people who share the academy; anyone else shows as an unnamed staff member.
  const profiles = ids.length ? await db.from("profiles").select("id,full_name,display_name,avatar_path").in("id", ids) : { data: [], error: null };
  contentError(profiles.error);
  // Private bucket: avatars come through signed URLs; a failure just leaves initials.
  const paths = (profiles.data ?? []).flatMap(p => p.avatar_path ?? []);
  const signed = paths.length ? (await db.storage.from("avatars").createSignedUrls(paths, 60 * 60)).data : null;
  const urls = new Map(signed?.flatMap(entry => entry.path && entry.signedUrl ? [[entry.path, entry.signedUrl] as const] : []));
  const people = new Map((profiles.data ?? []).map(p => [p.id, { id: p.id, name: p.display_name || p.full_name, avatarUrl: p.avatar_path ? urls.get(p.avatar_path) : undefined }]));
  return {
    drafts: (drafts.data ?? []).map(d => ({ kind: d.kind as "created" | "saved" | "version", document: d.document, at: d.saved_at, by: (d.saved_by && people.get(d.saved_by)) || null })),
    revisions: (revisions.data ?? []).map(r => ({ revision: r.revision, document: r.document, at: r.published_at, by: people.get(r.published_by) || null, savedAt: r.candidate_id ? savedAt.get(r.candidate_id) : undefined })),
  };
}
export type LessonHistory = Awaited<ReturnType<typeof readLessonHistory>>;

/** A manager's view of the lesson's schedule and whether a saved version can publish. RLS hides schedules from everyone else. */
export async function readLessonPublication(academyId: string, lessonId: string, authority?: Authority | null) {
  z.guid().parse(lessonId);
  const { db, manager } = await contentCaller(academyId, authority);
  if (!manager) throw new Error(contentMessage("forbidden"));
  const { data: lesson, error } = await db.from("content_lessons").select("published_revision").eq("academy_id", academyId).eq("id", lessonId).single();
  contentError(error);
  const [schedule, candidate] = await Promise.all([
    db.from("content_publication_schedules").select("generation,state,scheduled_for,next_attempt_at,reason").eq("academy_id", academyId).eq("lesson_id", lessonId).maybeSingle(),
    db.from("content_publication_candidates").select("lesson_version").eq("academy_id", academyId).eq("lesson_id", lessonId).eq("base_revision", lesson!.published_revision).order("sequence", { ascending: false }).limit(1).maybeSingle(),
  ]);
  contentError(schedule.error); contentError(candidate.error);
  const s = schedule.data;
  return {
    schedule: s && { generation: s.generation, state: s.state as "pending" | "published" | "cancelled" | "stopped", scheduledFor: s.scheduled_for, nextAttemptAt: s.next_attempt_at, reason: s.state === "stopped" && s.reason ? contentMessage(s.reason) : null },
    candidate: candidate.data && { lessonVersion: candidate.data.lesson_version },
  };
}
export type LessonPublication = Awaited<ReturnType<typeof readLessonPublication>>;
