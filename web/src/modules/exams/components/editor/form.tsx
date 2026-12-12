import { useRef, useState } from "react";
import { useFormContext } from "react-hook-form";
import { IconLock } from "@/components/shared/icons";

import { AudienceFields } from "@/components/shared/assessment/audience";
import { ImagesProvider } from "@/components/shared/assessment/images/context";
import { BasicsStep } from "@/components/shared/assessment/basics";
import { draftValidation } from "@/components/shared/assessment/draft-form";
import { AssessmentFormLoader, type FormContext } from "@/components/shared/assessment/load";
import type { FormStatus } from "@/components/shared/assessment/page";
import { AssessmentFormShell, type SaveResult } from "@/components/shared/assessment/shell";
import { newStash, PartEditor, type PartStash } from "@/components/shared/assessment/parts/editor";
import { sheetTotal, summarizeSheetPart } from "@/components/shared/assessment/sheet/types";
import { PartsList } from "@/components/shared/assessment/parts-list";
import type { Fixture, FixtureContext } from "@/components/shared/assessment/fixture";
import { FixtureImport } from "@/components/shared/assessment/fixture-import";
import { useFixtureAccess } from "@/modules/development";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { AcademyEntry } from "@/modules/academies";
import { AssessmentQuestionPicker } from "@/modules/question-bank/assessment-picker";
import { createNewExam, saveExam } from "../../actions";
import { examPermissions } from "../../permissions";
import { examsRootKey } from "../../queries";
import type { Exam, ExamDraft, ExamPartKind } from "../../types";
import {
  emptyExamValues, formErrors, MAX_CHOICES, MAX_PARTS, MAX_QUESTIONS, MAX_QUESTIONS_PER_PART, newPart, examDraftSchema, examToValues, valuesToDraft, type FormPart, type ExamFormValues,
} from "../../validation";
import { ExamStudentPreview } from "./student-preview";
import { ReviewStep } from "./review";
import { KIND_LABELS } from "../shared/labels";
import { detach, KINDS, PARTS } from "./sheet";
import { TimerFields } from "./timer";

export type { FormStatus };

type Props = {
  /** The parent re-mounts the form when the academy changes. */
  academy: AcademyEntry;
  exam?: Exam;
  onSaved: (exam: Exam) => void;
  onCancel: () => void;
  onStatusChange?: (status: FormStatus) => void;
};

/** Bank questions fit by type: choice questions in a Question Sheet, written ones in Written Work. */
const BANK_FIT = { choiceKinds: ["question_sheet"], writtenKinds: ["written_work"], maxChoices: PARTS.maxChoices, maxPrompt: 5000, maxChoice: 1000 };

const BASICS_FIELDS = ["title", "instructions", "audience", "levelId", "trackId", "groupIds", "timeLimit", "solutionNotes"];

const { resolver, parse } = draftValidation<ExamFormValues, ExamDraft>({ check: formErrors, toDraft: valuesToDraft, schema: examDraftSchema });
const toValues = (exam?: Exam) => (exam ? examToValues(exam) : emptyExamValues());

/** Create or edit a exam's preparation. Loads the active year (new exams), levels, tracks and groups. */
export function ExamForm(props: Props) {
  return (
    <AssessmentFormLoader academyId={props.academy.id} noun="exam" entityYearId={props.exam?.academicYearId}>
      {(context) => <ExamFields {...props} context={context} />}
    </AssessmentFormLoader>
  );
}

async function commit(academyId: string, context: FormContext, base: Exam | undefined, draft: ExamDraft, createId: string, origin?: "json"): Promise<SaveResult<Exam>> {
  const result = base
    ? await saveExam({ academyId, examId: base.id, expectedVersion: base.version, draft })
    : await createNewExam({ academyId, academicYearId: context.academicYearId, examId: createId, draft, ...(origin ? { origin } : {}) });
  return result.ok ? { ok: true, entity: result.exam } : { ok: false, message: result.message, conflict: result.code === "exam_conflict", uncertain: result.code === "unavailable" };
}

function ExamFields({ academy, exam, onSaved, onCancel, onStatusChange, context }: Props & { context: FormContext }) {
  // What the part editor set aside while the form is open; it survives moving between parts.
  const [stash] = useState<PartStash>(newStash);
  const { levels, tracks, levelNames, groups } = context;
  const permissions = exam ? examPermissions(academy.role, exam) : null;
  const structureLocked = permissions ? !permissions.editStructure : false;
  const targetLocked = permissions ? !permissions.editTarget : false;
  // Set once a development fixture fills this new draft, so its bank entries record JSON provenance.
  const origin = useRef<"json" | undefined>(undefined);
  const fixtures = useFixtureAccess(academy.slug);

  return (
    <AssessmentFormShell
      academy={academy} noun="exam" route="exams" entity={exam} locked={structureLocked || targetLocked}
      toValues={toValues} resolver={resolver} parse={parse}
      commit={(base, draft, createId) => commit(academy.id, context, base, draft, createId, origin.current)}
      rootKey={examsRootKey(academy.id)}
      tools={fixtures && <ExamFixture context={context} onLoaded={() => { origin.current = "json"; }} />}
      savedMessage={(saved) => (saved.ready ? "Exam saved. It’s ready to receive work." : "Exam saved. Finish setup before it can receive work.")}
      basicsFields={BASICS_FIELDS}
      preview={(values) => <ExamStudentPreview values={values} />}
      notice={(structureLocked || targetLocked) && (
        <Alert>
          <IconLock />
          <AlertTitle>{structureLocked ? "Questions are locked" : "Audience and timer are locked"}</AlertTitle>
          <AlertDescription>
            {structureLocked
              ? "Students or staff have recorded answers or marks, so parts, questions, choices and marks can’t change. You can still edit the title, instructions. Owners, Head Admins and Admins can correct a key or exclude a question from the exam page."
              : "Work has started, so the audience and timer can’t change. Parts and questions can change until answers or marks are recorded."}
          </AlertDescription>
        </Alert>
      )}
      basics={(
        <BasicsStep idPrefix="exam" sections={[
          {
            label: "Audience",
            content: (
              <AudienceFields idPrefix="exam" groups={groups} levels={levels} tracks={tracks} levelNames={levelNames} disabled={targetLocked}
                optional />
            ),
          },
          { label: "Timer", content: <TimerFields disabled={targetLocked} /> },
        ]} />
      )}
      parts={({ edit }) => (
        <PartsList<FormPart> locked={structureLocked} onEdit={edit} maxParts={MAX_PARTS} minParts={0}
          summarize={(part, index) => summarizeSheetPart(part, index, KIND_LABELS)} kinds={KINDS}
          create={(kind, position) => ({
            ...newPart(kind as ExamPartKind, position),
            questions: kind === "written_work" ? [{ prompt: "", modelAnswer: "", maxScore: "1", choices: [] }] : [],
          })} detach={detach} total={sheetTotal} />
      )}
      review={({ editDetails, editPart }) => (
        <ReviewStep levelNames={levelNames} tracks={tracks} groups={groups} onEditDetails={editDetails} onEditPart={editPart} />
      )}
      partEditor={({ index }) => <PartEditor config={PARTS} index={index} locked={structureLocked} stash={stash}
        questionPicker={target => <AssessmentQuestionPicker key={index} {...target} {...BANK_FIT}
          academyId={academy.id} academySlug={academy.slug} />} />}
      wrap={(children) => <ImagesProvider academyId={academy.id}>{children}</ImagesProvider>}
      onSaved={onSaved} onCancel={onCancel} onStatusChange={onStatusChange}
    />
  );
}

const EXAM_LIMITS = { maxParts: MAX_PARTS, maxQuestionsPerPart: MAX_QUESTIONS_PER_PART, maxQuestions: MAX_QUESTIONS, maxChoices: MAX_CHOICES, maxPrompt: 5000, maxChoice: 1000, maxInstructions: 5000 };

/** Development only: fills a new exam from a fixture file for review in the normal steps. */
function ExamFixture({ context, onLoaded }: { context: FormContext; onLoaded: () => void }) {
  const { setValue } = useFormContext<ExamFormValues>();
  const fixtureContext: FixtureContext = { type: "exam", limits: EXAM_LIMITS, levels: context.levels, levelNames: context.levelNames, tracks: context.tracks, groups: context.groups };
  function load(fixture: Fixture, place: (text: string) => string) {
    const values: Partial<ExamFormValues> = {
      title: fixture.title, instructions: fixture.instructions, solutionNotes: fixture.solutionNotes, ...fixture.audience,
      audience: fixture.audience.audience as ExamFormValues["audience"],
      timeLimit: fixture.timeLimitMinutes === null ? "" : String(fixture.timeLimitMinutes),
      parts: fixture.parts.map((part): FormPart => ({
        title: part.title, instructions: part.instructions, kind: part.kind as ExamPartKind,
        questions: part.questions.map((question) => ({
          prompt: place(question.prompt), modelAnswer: question.modelAnswer, maxScore: question.maxScore,
          choices: question.choices.map((choice) => ({ label: place(choice.label), isCorrect: choice.isCorrect })),
        })),
      })),
    };
    onLoaded();
    for (const [key, value] of Object.entries(values)) setValue(key as keyof ExamFormValues, value as never, { shouldDirty: true });
  }
  return <FixtureImport context={fixtureContext} onLoad={load} />;
}
