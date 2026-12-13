import { z } from "zod";

import {
  ASSIGNMENT_AUDIENCES, ASSIGNMENT_STATES, PART_KINDS, WORK_STATUSES, type Assignment, type AudiencePreview, type PublishFailureReason, type StudentWork,
} from "./types";

/** Parses the database's snake_case assignment document (get_assignment and every command). */
const correctionSchema = z.object({ revision: z.number().int(), question_id: z.string(), part_id: z.string(), operation: z.enum(["key", "exclusion"]), previous_choice_id: z.string().nullable(), choice_id: z.string().nullable(), previous_max_score: z.string(), max_score: z.string(), created_by: z.string(), created_at: z.string() });
const assignmentSchema = z.object({
  scoring_revision: z.number().int().default(1), authored_max_score: z.string().optional(), corrections: z.array(correctionSchema).default([]),
  id: z.string(),
  academy_id: z.string(),
  academic_year_id: z.string(),
  title: z.string(),
  instructions: z.string(),
  audience: z.enum(ASSIGNMENT_AUDIENCES),
  level_id: z.string().nullable(),
  track_id: z.string().nullable(),
  group_ids: z.array(z.string()),
  due_at: z.string().nullable(),
  state: z.enum(ASSIGNMENT_STATES),
  max_score: z.string(),
  part_count: z.number().int(),
  recipient_count: z.number().int(),
  cohort_revision: z.number().int().optional(),
  cohort: z.object({
    revision: z.number().int(), source: z.enum(["existing_recipients", "first_audience", "audience_reset"]), captured_at: z.string(),
    audience_basis: z.object({ audience: z.enum(ASSIGNMENT_AUDIENCES), level_id: z.string().nullable(), track_id: z.string().nullable(), group_ids: z.array(z.string()) }),
  }).nullable().optional(),
  current_required_count: z.number().int().optional(),
  eligible_count: z.number().int().optional(),
  optional_eligible_count: z.number().int().optional(),
  version: z.number().int(),
  created_by: z.string(),
  created_at: z.string(),
  updated_by: z.string(),
  updated_at: z.string(),
  published_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  archived_at: z.string().nullable(),
  year_open: z.boolean(),
  has_activity: z.boolean(),
  ready: z.boolean(),
  parts: z.array(z.object({
    id: z.string(), position: z.number().int(), title: z.string(), instructions: z.string(), max_score: z.string(), authored_max_score: z.string().optional(),
    kind: z.enum(PART_KINDS).nullable(), response_mode: z.enum(["typed", "upload"]).nullish(),
    issues: z.array(z.enum(["maximum", "questions", "choices", "correct_choice", "prompt", "choice_text"])),
    questions: z.array(z.object({
      id: z.string(), position: z.number().int(), prompt: z.string(), model_answer: z.string().optional(), max_score: z.string(), excluded: z.boolean().default(false),
      choices: z.array(z.object({ id: z.string(), position: z.number().int(), label: z.string(), is_correct: z.boolean() })),
    })),
  })),
});

export function toAssignment(value: unknown): Assignment {
  const row = assignmentSchema.parse(value);
  return {
    scoringRevision: row.scoring_revision, authoredMaxScore: row.authored_max_score ?? row.max_score,
    corrections: row.corrections.map((c) => ({ revision: c.revision, questionId: c.question_id, partId: c.part_id, operation: c.operation, previousChoiceId: c.previous_choice_id, choiceId: c.choice_id, previousMaxScore: c.previous_max_score, maxScore: c.max_score, createdBy: c.created_by, createdAt: c.created_at })),
    id: row.id,
    academyId: row.academy_id,
    academicYearId: row.academic_year_id,
    title: row.title,
    instructions: row.instructions,
    audience: row.audience,
    levelId: row.level_id,
    trackId: row.track_id,
    groupIds: row.group_ids,
    dueAt: row.due_at,
    state: row.state,
    maxScore: row.max_score,
    partCount: row.part_count,
    recipientCount: row.recipient_count,
    cohortRevision: row.cohort_revision,
    cohort: row.cohort ? { revision: row.cohort.revision, source: row.cohort.source, capturedAt: row.cohort.captured_at,
      audienceBasis: { audience: row.cohort.audience_basis.audience, levelId: row.cohort.audience_basis.level_id, trackId: row.cohort.audience_basis.track_id, groupIds: row.cohort.audience_basis.group_ids } } : row.cohort,
    currentRequiredCount: row.current_required_count,
    eligibleCount: row.eligible_count,
    optionalEligibleCount: row.optional_eligible_count,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    closedAt: row.closed_at,
    archivedAt: row.archived_at,
    yearOpen: row.year_open,
    hasActivity: row.has_activity,
    ready: row.ready,
    parts: row.parts.map((part) => ({
      id: part.id, position: part.position, title: part.title, instructions: part.instructions, maxScore: part.max_score,
      ...(part.response_mode && { responseMode: part.response_mode }),
      kind: part.kind, issues: part.issues, authoredMaxScore: part.authored_max_score ?? part.max_score,
      questions: part.questions.map((question) => ({
        ...(part.response_mode && { modelAnswer: question.model_answer ?? "" }),
        id: question.id, position: question.position, prompt: question.prompt, maxScore: question.max_score, excluded: question.excluded,
        choices: question.choices.map((choice) => ({ id: choice.id, position: choice.position, label: choice.label, isCorrect: choice.is_correct })),
      })),
    })),
  };
}

const previewSchema = z.object({ recipient_count: z.number().int(), uncoded_count: z.number().int() });

export function toAudiencePreview(value: unknown): AudiencePreview {
  const row = previewSchema.parse(value);
  return { recipientCount: row.recipient_count, uncodedCount: row.uncoded_count };
}

const workStatus = z.enum(WORK_STATUSES);
const studentSchema = z.object({
  scoring_revision: z.number().int().default(1),
  mark_history: z.array(z.object({ revision: z.number().int(), part_id: z.string(), mark: z.object({ score: z.string(), max_score: z.string(), kind: z.enum(["mark", "excused"]), reason: z.string().nullable(), from_answers: z.boolean(), requires_remark: z.boolean(), scoring_revision: z.number().int() }) })).default([]),
  publications: z.array(z.object({ revision: z.number().int(), scoring_revision: z.number().int(), total: z.string(), max_score: z.string(), feedback: z.string(), published_at: z.string() })).default([]),
  annual_student_record_id: z.string(),
  required: z.boolean().default(true),
  requirement_ended_at: z.string().nullable().default(null),
  requirement_source: z.enum(["required_cohort", "late_eligibility"]).default("required_cohort"),
  cohort_revision: z.number().int().nullable().optional(),
  eligible: z.boolean().default(true),
  full_name: z.string(),
  archived: z.boolean(),
  group_name: z.string().nullable(),
  student_code: z.string().nullable(),
  work_status: workStatus,
  received_at: z.string().nullable(),
  work_note: z.string(),
  feedback: z.string(),
  version: z.number().int(),
  marks: z.array(z.object({
    part_id: z.string(), kind: z.enum(["mark", "excused"]), score: z.string(), reason: z.string().nullable(), from_answers: z.boolean().default(false), requires_remark: z.boolean().default(false),
  })),
  answers: z.array(z.object({ question_id: z.string(), part_id: z.string(), choice_id: z.string().nullable(), score: z.string() })).default([]),
  marked_parts: z.number().int(),
  updated_at: z.string().nullable().default(null),
  total: z.string().nullable(),
  marking: z.enum(["unmarked", "partial", "complete"]),
  publication: z.object({ max_score: z.string().optional(), scoring_revision: z.number().int().optional(), revision: z.number().int(), total: z.string(), work_status: workStatus, published_at: z.string() }).nullable(),
  publication_state: z.enum(["unpublished", "published", "pending_correction"]),
});

export function toStudentWork(value: unknown): StudentWork {
  const row = studentSchema.parse(value);
  return {
    scoringRevision: row.scoring_revision,
    markHistory: row.mark_history.map((h) => ({ revision: h.revision, partId: h.part_id, mark: { score: h.mark.score, maxScore: h.mark.max_score, kind: h.mark.kind, reason: h.mark.reason, fromAnswers: h.mark.from_answers, requiresRemark: h.mark.requires_remark, scoringRevision: h.mark.scoring_revision } })),
    publications: row.publications.map((p) => ({ revision: p.revision, scoringRevision: p.scoring_revision, total: p.total, maxScore: p.max_score, feedback: p.feedback, publishedAt: p.published_at })),
    recordId: row.annual_student_record_id,
    required: row.required,
    requirementEndedAt: row.requirement_ended_at,
    requirementSource: row.requirement_source,
    cohortRevision: row.cohort_revision,
    eligible: row.eligible,
    fullName: row.full_name,
    archived: row.archived,
    groupName: row.group_name,
    studentCode: row.student_code,
    workStatus: row.work_status,
    receivedAt: row.received_at,
    workNote: row.work_note,
    feedback: row.feedback,
    version: row.version,
    marks: row.marks.map((mark) => ({ partId: mark.part_id, kind: mark.kind, score: mark.score, reason: mark.reason, fromAnswers: mark.from_answers, requiresRemark: mark.requires_remark })),
    answers: row.answers.map((answer) => ({ questionId: answer.question_id, partId: answer.part_id, choiceId: answer.choice_id, score: answer.score })),
    markedParts: row.marked_parts,
    updatedAt: row.updated_at,
    total: row.total,
    marking: row.marking,
    publication: row.publication
      ? { maxScore: row.publication.max_score, scoringRevision: row.publication.scoring_revision, revision: row.publication.revision, total: row.publication.total, workStatus: row.publication.work_status, publishedAt: row.publication.published_at }
      : null,
    publicationState: row.publication_state,
  };
}

const listSchema = z.object({ total: z.number().int(), items: z.array(z.unknown()) });

export function toStudentList(value: unknown): { total: number; students: StudentWork[] } {
  const row = listSchema.parse(value);
  return { total: row.total, students: row.items.map(toStudentWork) };
}

const saveSchema = z.object({
  outcome: z.enum(["saved", "unchanged", "conflict"]), recipient: z.unknown(), work_recorded: z.boolean().optional(), replayed: z.boolean().optional(),
});

export function toSaveMarks(value: unknown) {
  const row = saveSchema.parse(value);
  return { outcome: row.outcome, student: toStudentWork(row.recipient), workRecorded: row.work_recorded ?? false, replayed: row.replayed ?? false };
}

const publishSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("published"),
    results: z.array(z.object({ annual_student_record_id: z.string(), outcome: z.enum(["published", "corrected", "unchanged"]), revision: z.number().int() })),
    replayed: z.boolean().optional(),
  }),
  z.object({
    outcome: z.literal("rejected"),
    failures: z.array(z.object({ annual_student_record_id: z.string(), reason: z.enum(["not_recipient", "stale", "incomplete"]) })),
  }),
]);

export function toPublish(value: unknown) {
  const row = publishSchema.parse(value);
  if (row.outcome === "rejected") {
    return { outcome: "rejected" as const, failures: row.failures.map((failure) => ({ recordId: failure.annual_student_record_id, reason: failure.reason as PublishFailureReason })) };
  }
  return {
    outcome: "published" as const,
    results: row.results.map((result) => ({ recordId: result.annual_student_record_id, outcome: result.outcome, revision: result.revision })),
    replayed: row.replayed ?? false,
  };
}
