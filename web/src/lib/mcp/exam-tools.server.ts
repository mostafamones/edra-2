import "@tanstack/react-start/server-only";
import { z } from "zod";
import { announceResults, getExam, getStudent, listExams, listStudents, saveMarks } from "@/modules/exams/server";
import type { ExamStudent } from "@/modules/exams/types";
import { academyId, audit, check, lowRisk, prepares, ToolMessage, unwrap, type Executor, type ToolKit } from "./toolkit.server";

/** Exams and Written Work marks. Marks stay staff-only until results are announced, which needs confirmation. */

const examId = z.guid().describe("Exam id from list_exams.");
const score = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/).describe("Exact decimal, e.g. \"3\" or \"2.5\".");
const PHASES = ["preparing", "ready", "scheduled", "open", "headroom", "closed", "archived"] as const;

const student = (item: ExamStudent) => ({
  studentRecordId: item.recordId, fullName: item.fullName, group: item.groupName, studentCode: item.studentCode, archived: item.archived,
  eligible: item.eligible, version: item.version, startedAt: item.attempt?.startedAt ?? null, submittedAt: item.submission?.submittedAt ?? null,
  source: item.submission?.source ?? null, result: item.result, feedback: item.feedback, publicationState: item.publicationState,
  announcedTotal: item.publication?.total ?? null,
});

/** Submitted, completely scored and not yet announced at its current state. */
const announceable = (item: ExamStudent) => item.submission !== null && item.result?.complete === true && item.publicationState !== "published";

export const examExecutors: Record<string, Executor> = {
  "exam.announce_results": async (context, academy, input: { examId: string; expectedScoringRevision: number; key: string; items: { recordId: string; expectedVersion: number }[] }) => {
    const result = check(await announceResults({ academyId: academy, ...input }, context.authority));
    // All or nothing: a student changed, isn't submitted or is incomplete. Nothing was announced.
    if (result.outcome === "rejected") return { outcome: "rejected", failures: result.failures };
    audit(context, academy, "exam.announce_results", input.examId);
    const counts = { published: 0, corrected: 0, unchanged: 0 };
    for (const item of result.results) counts[item.outcome] += 1;
    return { outcome: "published", examId: input.examId, ...counts };
  },
};

export function registerExamTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_exams", {
    title: "List exams", description: "List the academy's exams, newest first, with phase (preparing … closed), window, maximum score and submitted/announced counts. Filter by title or phase.",
    inputSchema: z.strictObject({
      academyId, search: z.string().trim().max(200).optional(), phase: z.enum(PHASES).optional(), includeArchived: z.boolean().default(false),
      limit: z.number().int().min(1).max(50).default(20), offset: z.number().int().min(0).max(100000).default(0),
    }), ...read,
  }, ({ academyId: id, search, phase, includeArchived, limit, offset }) => respond(async () => {
    const page = unwrap(await listExams({ academyId: academy(id), search: search ?? "", phase: phase ?? null, includeArchived, limit, offset }, authority));
    return { total: page.total, limit, offset, exams: page.exams };
  }));

  server.registerTool("get_exam", {
    title: "Read exam", description: "Read an exam: window, phase, counts, scoring revision and its parts and questions with ids, maximum scores, model answers and choices (question ids are needed to save marks).",
    inputSchema: z.strictObject({ academyId, examId }), ...read,
  }, ({ academyId: id, examId: exam }) => respond(async () => {
    const item = unwrap(await getExam(academy(id), exam, authority));
    return { exam: {
      id: item.id, title: item.title, instructions: item.instructions, phase: item.phase, audience: item.audience, opensAt: item.opensAt,
      closesAt: item.closesAt, timeLimitMinutes: item.timeLimitMinutes, maxScore: item.effectiveMaxScore, questionCount: item.questionCount,
      scoringRevision: item.scoringRevision, ready: item.ready, fullyAutomatic: item.fullyAutomatic, counts: item.counts,
      parts: item.parts.map(part => ({
        id: part.id, title: part.title, kind: part.kind,
        questions: part.questions.map(question => ({
          id: question.id, number: question.number, prompt: question.prompt, maxScore: question.maxScore, excluded: question.excluded,
          modelAnswer: question.modelAnswer, choices: question.choices.map(choice => ({ id: choice.id, label: choice.label, isCorrect: choice.isCorrect })),
        })),
      })),
    } };
  }));

  server.registerTool("list_exam_students", {
    title: "List exam students", description: "List an exam's students with attempt, submission, private result (complete, total, marked/required), version and announcement state.",
    inputSchema: z.strictObject({
      academyId, examId, filter: z.enum(["all", "submitted", "needs_marking", "ready_to_announce", "announced"]).default("all"),
      search: z.string().trim().max(100).optional(),
    }), ...read,
  }, ({ academyId: id, examId: exam, filter, search }) => respond(async () => {
    const page = unwrap(await listStudents(academy(id), exam, authority));
    const needle = search?.toLowerCase();
    const students = page.students.filter(item => {
      if (needle && !item.fullName.toLowerCase().includes(needle) && !item.studentCode?.toLowerCase().startsWith(needle)) return false;
      if (filter === "submitted") return item.submission !== null;
      if (filter === "needs_marking") return item.submission !== null && item.result?.complete === false;
      if (filter === "ready_to_announce") return announceable(item);
      if (filter === "announced") return item.publication !== null;
      return true;
    });
    return { total: students.length, students: students.map(student) };
  }));

  server.registerTool("get_exam_student", {
    title: "Read exam student", description: "Read one student's exam work: each question's submitted answer, mark and score, plus announced result revisions.",
    inputSchema: z.strictObject({ academyId, examId, studentRecordId: z.guid() }), ...read,
  }, ({ academyId: id, examId: exam, studentRecordId }) => respond(async () => {
    const { student: item, detail } = unwrap(await getStudent(academy(id), exam, studentRecordId, authority));
    return {
      student: student(item),
      questions: detail.questions.map(question => ({
        questionId: question.questionId, number: question.number, kind: question.kind, maxScore: question.maxScore, excluded: question.excluded,
        answer: question.submittedAnswer, mark: question.mark, score: question.score,
      })),
      announcements: detail.publications.map(publication => ({ revision: publication.revision, total: publication.total, maxScore: publication.maxScore, publishedAt: publication.publishedAt })),
    };
  }));

  if (!context.canEdit) return;

  server.registerTool("save_exam_marks", {
    title: "Save exam marks", description: "Save one student's Written Work marks and/or feedback against their version from list_exam_students. Marks stay staff-only until results are announced. A stale version saves nothing and returns the current row.",
    inputSchema: z.strictObject({
      academyId, examId, studentRecordId: z.guid(), expectedVersion: z.number().int().min(1),
      marks: z.array(z.strictObject({ questionId: z.guid(), score: score.nullable().describe("Null clears the mark.") })).max(300).default([]),
      feedback: z.string().max(5000).optional(),
    }).refine(input => input.marks.length > 0 || input.feedback !== undefined, "Provide marks or feedback."), ...write(lowRisk),
  }, ({ academyId: id, examId: exam, studentRecordId, expectedVersion, marks, feedback }) => respond(async () => {
    const target = academy(id);
    const result = check(await saveMarks({ academyId: target, examId: exam, recordId: studentRecordId, expectedVersion, marks, feedback, key: crypto.randomUUID() }, authority));
    if (result.outcome === "saved") audit(context, target, "exam.marks", exam);
    return { outcome: result.outcome, student: student(result.student) };
  }));

  server.registerTool("prepare_announce_exam_results", {
    title: "Prepare to announce exam results", description: "Preview announcing exam results to students and parents: every complete result not yet announced (or changed since), or only the listed students. Returns a confirmationId; nothing is announced until confirm_action. A scoring correction or mark change after the preview rejects the confirmation.",
    inputSchema: z.strictObject({ academyId, examId, studentRecordIds: z.array(z.guid()).min(1).max(500).optional() }), ...write(prepares),
  }, ({ academyId: id, examId: exam, studentRecordIds }) => respond(async () => {
    const target = academy(id);
    const [item, page] = await Promise.all([getExam(target, exam, authority).then(unwrap), listStudents(target, exam, authority).then(unwrap)]);
    const wanted = studentRecordIds && new Set(studentRecordIds.map(value => value.toLowerCase()));
    const students = page.students.filter(entry => announceable(entry) && (!wanted || wanted.has(entry.recordId.toLowerCase())));
    if (wanted && students.length < wanted.size) throw new ToolMessage("Some of these students have no complete result waiting to be announced.");
    if (!students.length) throw new ToolMessage("No complete results are waiting to be announced.");
    return context.pending.put("exam.announce_results", target, {
      examId: exam, expectedScoringRevision: item.scoringRevision, key: crypto.randomUUID(),
      items: students.map(entry => ({ recordId: entry.recordId, expectedVersion: entry.version })),
    }, {
      action: "Announce exam results", academy: context.academy(id).name, exam: item.title, maxScore: item.effectiveMaxScore, students: students.length,
      results: students.slice(0, 100).map(entry => ({ name: entry.fullName, total: entry.result?.total ?? null, previouslyAnnounced: entry.publication?.total ?? null })),
    });
  }));
}
