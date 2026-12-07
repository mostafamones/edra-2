import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { copyText } from "@/lib/clipboard";
import type { ArgValues, StructuredCommand } from "@/lib/commands";
import { newUuid } from "@/lib/uuid";
import type { AcademyEntry } from "@/modules/academies";
import { loadWorkspace } from "./actions";
import { grantLessonAccess, loadAccessWorkspace, revokeLessonAccess } from "./access/actions";
import { generateCoupons, loadCouponBatch, loadCouponBatches } from "./coupons/actions";
import { couponOptions } from "./coupons/queries";
import { availableCouponTypes, formatCoupon, withAcademyScopes, type CouponType } from "./coupons/types";
import { runLessonAction } from "./components/lesson-action";
import { lessonPanelOptions } from "./panels";
import { revisionChanges } from "./revisions";
import { documentSchema, unwrapContent, type ContentLesson } from "./types";

/** The few student fields /access needs; the menu passes its warm search index. */
export type MenuStudent = { id: string; name: string; phone: string; levelId: string; trackId: string | null; archived: boolean };

const COPIED_KEY = (academyId: string) => `edra:copied-coupons:${academyId}`;
/** Codes this browser already handed out, so /coupon twice gives two codes. */
function copiedCodes(academyId: string): string[] {
  try { return JSON.parse(localStorage.getItem(COPIED_KEY(academyId)) ?? "[]") as string[]; } catch { return []; }
}
function rememberCopied(academyId: string, id: string) {
  try { localStorage.setItem(COPIED_KEY(academyId), JSON.stringify([id, ...copiedCodes(academyId)].slice(0, 500))); } catch { /* storage unavailable: a repeat may reuse a code */ }
}
/** The clipboard fallback needs a field inside the open dialog, whose focus trap would block one elsewhere. */
const clipboardHost = () => document.activeElement?.closest<HTMLElement>("[role=dialog]") ?? document.body;

/** What publishing would release: the working draft against the live publication. */
function PublishPreview({ academyId, lesson }: { academyId: string; lesson: ContentLesson }) {
  const panels = useQuery(lessonPanelOptions(academyId, lesson.id));
  const history = panels.data?.history;
  if (panels.isPending) return <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Loading changes…</p>;
  if (!history?.ok) return <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Couldn’t load the changes.</p>;
  const live = history.value.revisions[0], parsed = live ? documentSchema.safeParse(live.document) : null;
  const summary = revisionChanges(parsed?.success ? parsed.data : null, lesson.draft);
  const lines = [...summary.lines, ...summary.details].slice(0, 6);
  return <div className="px-3 py-2 text-sm">
    <p className="font-medium">{summary.headline || "No changes"}</p>
    {lines.length > 0 && <ul className="mt-1 list-disc ps-5 text-muted-foreground">{lines.map(line => <li key={line}>{line}</li>)}</ul>}
  </div>;
}

/** Content commands for the search menu: publish changes, lesson access and coupons. The database decides every write. */
export function useContentMenuCommands(academy: AcademyEntry | null, userId: string | undefined, enabled: boolean, students: MenuStudent[]): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  const ready = enabled && !!academy && !!userId;
  const workspace = useQuery({ queryKey: ["content", academyId, "workspace"], queryFn: () => loadWorkspace(academyId), enabled: ready });
  const coupons = useQuery({ ...couponOptions(userId ?? "", academyId), enabled: ready });

  return useMemo(() => {
    if (!academy || !userId) return [];
    const data = workspace.data;
    const openYears = new Set(data?.years.filter(year => !year.closed_at).map(year => year.id));
    const programs = new Map(data?.programs.map(program => [program.id, program]));
    const live = (lesson: ContentLesson) => lesson.state !== "archived" && lesson.published_revision > 0 && openYears.has(programs.get(lesson.program_id)?.academic_year_id ?? "");
    const lessonById = (id: string | undefined) => data?.lessons.find(lesson => lesson.id === id);
    const student = (values: ArgValues) => students.find(row => row.id === values.student);
    const refresh = () => queryClient.invalidateQueries({ queryKey: ["content", academy.id] });
    const commands: StructuredCommand[] = [];

    if (data?.manager) commands.push({
      id: "content-publish", name: "publish", title: "Publish lesson changes", keywords: "publish release content lesson lesson draft", submitLabel: "Publish",
      args: [{ name: "lesson", label: "Lesson", kind: "choice", choices: () => data.lessons.filter(lesson => live(lesson) && lesson.version !== lesson.published_version)
        .map(lesson => ({ value: lesson.id, label: lesson.draft.title, detail: data.levelNames[programs.get(lesson.program_id)?.level_id ?? ""] })) }],
      preview: values => { const lesson = lessonById(values.lesson); return lesson ? <PublishPreview academyId={academy.id} lesson={lesson} /> : null; },
      run: async values => {
        const lesson = lessonById(values.lesson);
        if (!lesson) return { ok: false, message: "This lesson is no longer available." };
        try { await runLessonAction({ academyId: academy.id, lessonId: lesson.id, version: lesson.version }, "publish"); }
        catch (error) { return { ok: false, message: error instanceof Error ? error.message : "Could not publish. Try again." }; }
        finally { await refresh(); }
        return { ok: true, message: `${lesson.draft.title} was published.`, href: `/${academy.slug}/content/${lesson.id}` };
      },
    });

    if (data) commands.push({
      id: "content-access", name: "access", title: "Grant or revoke lesson access", keywords: "access lesson grant revoke unlock content", submitLabel: "Apply",
      args: [
        { name: "student", label: "Student", kind: "choice", choices: () => students.filter(row => !row.archived)
          .map(row => ({ value: row.id, label: row.name, detail: row.phone, keywords: row.phone })) },
        { name: "lesson", label: "Lesson", kind: "choice", hidden: values => !values.student, choices: values => {
          const row = student(values);
          return row && data.lessons.filter(lesson => {
            const program = programs.get(lesson.program_id);
            return live(lesson) && program?.level_id === row.levelId && (!program.track_id || program.track_id === row.trackId);
          }).map(lesson => ({ value: lesson.id, label: lesson.draft.title }));
        } },
        { name: "action", label: "Action", kind: "choice", hidden: values => !values.lesson,
          choices: () => [{ value: "grant", label: "Grant" }, ...(data.manager ? [{ value: "revoke", label: "Revoke" }] : [])] },
        { name: "reason", label: "Reason", kind: "text", hidden: values => values.action !== "revoke",
          parse: raw => raw.trim() ? { value: raw.trim().slice(0, 1000) } : { error: "Enter a reason." } },
      ],
      run: async values => {
        const row = student(values), lesson = lessonById(values.lesson);
        if (!row || !lesson) return { ok: false, message: "This student or lesson is no longer available." };
        try {
          const view = unwrapContent(await loadAccessWorkspace({ academyId: academy.id, lessonId: lesson.id, search: row.name }));
          const record = view.records.find(item => item.id === row.id);
          if (!record) return { ok: false, message: `${row.name} can’t receive this lesson.` };
          if (values.action === "revoke") {
            if (record.access.status !== "active" || !record.access.grantId) return { ok: false, message: `${row.name} has no active access to revoke.` };
            unwrapContent(await revokeLessonAccess({ academyId: academy.id, lessonId: lesson.id, recordId: row.id, grantId: record.access.grantId, reason: values.reason, requestId: newUuid() }));
          } else {
            unwrapContent(await grantLessonAccess({ academyId: academy.id, lessonId: lesson.id, recordId: row.id, expectedGrantId: record.access.grantId, expectedRevision: view.publishedRevision, requestId: newUuid() }));
          }
        } catch (error) { return { ok: false, message: error instanceof Error ? error.message : "Could not change access. Try again." }; }
        finally { await queryClient.invalidateQueries({ queryKey: ["content", academy.id] }); }
        return { ok: true, message: `${values.action === "revoke" ? "Revoked" : "Granted"} ${lesson.draft.title} for ${row.name}.` };
      },
    });

    const scope = withAcademyScopes(coupons.data?.programs.filter(program => !program.closed) ?? [])[0];
    const types = scope && coupons.data ? availableCouponTypes(coupons.data.types, scope) : undefined;
    const typeArg = { name: "type", label: "Coupon type", kind: "choice" as const, choices: () => types?.map(type => ({ value: type.id, label: type.name, detail: type.prefix })) };
    const typeOf = (values: ArgValues) => types?.find(type => type.id === values.type);
    const generate = (type: CouponType & { virtual?: boolean }, quantity: number) => generateCoupons({ academyId: academy.id, yearId: scope!.yearId, levelId: null, trackId: null,
      typeId: type.virtual ? null : type.id, quantity, requestId: newUuid() }).then(unwrapContent);

    if (scope) commands.push({
      id: "coupon-copy", name: "coupon", title: "Copy an unused coupon", keywords: "coupon code copy free unused", submitLabel: "Copy coupon", instant: true,
      args: [typeArg],
      run: async values => {
        const type = typeOf(values);
        if (!type) return { ok: false, message: "Choose a coupon type." };
        const copied = new Set(copiedCodes(academy.id));
        // Started inside the key press, so the browser keeps the clipboard permission while the code loads.
        const code = (async () => {
          // shortcut: scans the newest 4 pages (100 batches) of this year; older unused codes are skipped.
          for (let page = 0; page < 4; page++) {
            const batches = unwrapContent(await loadCouponBatches({ academyId: academy.id, yearId: scope.yearId, levelId: null, trackId: null, academyWide: true, prefix: null, search: "", page }));
            for (const batch of batches.batches.filter(item => item.prefix === type.prefix && item.type_name === type.name && item.quantity > item.redeemed + item.revoked)) {
              const unused = unwrapContent(await loadCouponBatch({ academyId: academy.id, batchId: batch.id })).codes.find(item => item.status === "unused" && !copied.has(item.id));
              if (unused) { rememberCopied(academy.id, unused.id); return formatCoupon(unused.code, unused.prefix); }
            }
            if (!batches.hasMore) break;
          }
          throw new Error(`No unused ${type.name} coupons. Generate some with /generate coupons.`);
        })();
        try { await copyText(code, clipboardHost()); return { ok: true, message: `Copied ${await code}.` }; }
        catch (error) { return { ok: false, message: error instanceof Error ? error.message : "Could not copy a coupon." }; }
      },
    }, {
      id: "coupon-generate", name: "generate coupons", title: "Generate coupons", keywords: "coupons generate create batch codes", submitLabel: "Generate and copy", instant: true,
      args: [typeArg, { name: "count", label: "Count", kind: "text",
        parse: raw => { const count = Number(raw.trim()); return Number.isInteger(count) && count >= 1 && count <= 1000 ? { value: String(count) } : { error: "Enter 1 to 1,000." }; } }],
      run: async values => {
        const type = typeOf(values);
        if (!type) return { ok: false, message: "Choose a coupon type." };
        const batch = generate(type, Number(values.count));
        try {
          await copyText(batch.then(result => result.codes.map(item => formatCoupon(item.code, item.prefix)).join("\n")), clipboardHost());
          const result = await batch;
          await queryClient.invalidateQueries({ queryKey: ["content-coupons", userId, academy.id] });
          return { ok: true, message: `Generated and copied ${result.codes.length} ${type.name} coupon${result.codes.length === 1 ? "" : "s"}.`, href: `/${academy.slug}/manage/access` };
        } catch (error) { return { ok: false, message: error instanceof Error ? error.message : "Could not generate coupons." }; }
      },
    });
    return commands;
  }, [academy, userId, workspace.data, coupons.data, students, queryClient]);
}
