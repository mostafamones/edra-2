import { useRef, useState } from "react";
import { useFormContext } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { AudienceFields } from "@/components/shared/assessment/audience";
import { BasicsStep } from "@/components/shared/assessment/basics";
import { AssessmentFormLoader, type FormContext } from "@/components/shared/assessment/load";
import type { FormStatus } from "@/components/shared/assessment/page";
import { AssessmentFormShell, type SaveResult } from "@/components/shared/assessment/shell";
import type { AcademyEntry } from "@/modules/academies";
import { createNewAssignment, saveAssignment } from "../../actions";
import { assignmentPermissions } from "../../permissions";
import { assignmentsRootKey } from "../../queries";
import type { Assignment, AssignmentDraft } from "../../types";
import { assignmentFormDefaults, assignmentFormSchema, MAX_CHOICES, MAX_PARTS, MAX_QUESTIONS, type AssignmentFormValues, type FormPart } from "../../validation";
import type { Fixture, FixtureContext } from "@/components/shared/assessment/fixture";
import { FixtureImport } from "@/components/shared/assessment/fixture-import";
import { useFixtureAccess } from "@/modules/development";
import { AudienceCount } from "./count";
import { DueFields } from "./due";
import { ImagesProvider } from "@/components/shared/assessment/images/context";
import { newStash } from "@/components/shared/assessment/parts/editor";
import { PartEditor, type PartStash } from "./parts/editor";
import { PartsList } from "./parts/list";
import { AssignmentStudentPreview } from "./student-preview";
import { ReviewStep } from "./review";

export type { FormStatus };

type Props = {
  /** The parent re-mounts the form when the academy changes. */
  academy: AcademyEntry;
  assignment?: Assignment;
  onSaved: (assignment: Assignment) => void;
  onCancel: () => void;
  onStatusChange?: (status: FormStatus) => void;
};

const BASICS_FIELDS = ["title", "instructions", "dueDate", "dueTime", "audience", "levelId", "trackId", "groupIds"];

const resolver = zodResolver(assignmentFormSchema);
const parse = (values: Parameters<typeof assignmentFormSchema.safeParse>[0]): AssignmentDraft | null => {
  const parsed = assignmentFormSchema.safeParse(values);
  return parsed.success ? parsed.data : null;
};

/** Create or edit an assignment; loads the academic year, levels, tracks, and groups it needs. */
export function AssignmentForm(props: Props) {
  return (
    <AssessmentFormLoader academyId={props.academy.id} noun="assignment" entityYearId={props.assignment?.academicYearId}>
      {(context) => <AssignmentFields {...props} context={context} />}
    </AssessmentFormLoader>
  );
}

async function commit(academyId: string, context: FormContext, base: Assignment | undefined, draft: AssignmentDraft, createId: string, origin?: "json"): Promise<SaveResult<Assignment>> {
  const result = base
    ? await saveAssignment({ academyId, assignmentId: base.id, expectedVersion: base.version, draft })
    : await createNewAssignment({ academyId, academicYearId: context.academicYearId, assignmentId: createId, draft, ...(origin ? { origin } : {}) });
  return result.ok ? { ok: true, entity: result.assignment } : { ok: false, message: result.message, conflict: result.code === "assignment_conflict", uncertain: result.code === "unavailable" };
}

function AssignmentFields({ academy, assignment, onSaved, onCancel, onStatusChange, context }: Props & { context: FormContext }) {
  const { academicYearId, levels, tracks, levelNames, groups } = context;
  // Marking started: the structure and audience are read-only, and text details are saved explicitly.
  const locked = assignment ? !assignmentPermissions(academy.role, assignment).editStructure : false;
  // What the part editor set aside while the form is open; it survives moving between parts.
  const [stash] = useState<PartStash>(newStash);
  // Set once a development fixture fills this new draft, so its bank entries record JSON provenance.
  const origin = useRef<"json" | undefined>(undefined);
  const fixtures = useFixtureAccess(academy.slug);

  return (
    <AssessmentFormShell
      academy={academy} noun="assignment" route="assignments" entity={assignment} locked={locked}
      toValues={assignmentFormDefaults} resolver={resolver} parse={parse}
      commit={(base, draft, createId) => commit(academy.id, context, base, draft, createId, origin.current)}
      tools={fixtures && <AssignmentFixture context={context} onLoaded={() => { origin.current = "json"; }} />}
      rootKey={assignmentsRootKey(academy.id)} savedMessage={(_, created) => (created ? "Assignment created." : "Assignment saved.")}
      basicsFields={BASICS_FIELDS}
      preview={(values) => <AssignmentStudentPreview values={values} />}
      basics={(
        <BasicsStep idPrefix="assignment" aside={<DueFields />} sections={[{
          label: "Audience",
          content: (
            <AudienceFields idPrefix="assignment" groups={groups} levels={levels} tracks={tracks} levelNames={levelNames} disabled={locked}
              count={<AudienceCount academyId={academy.id} academicYearId={academicYearId} />} />
          ),
        }]} />
      )}
      parts={({ edit }) => <PartsList locked={locked} onEdit={edit} />}
      review={({ editDetails, editPart }) => (
        <ReviewStep levelNames={levelNames} tracks={tracks} groups={groups} onEditDetails={editDetails} onEditPart={editPart} />
      )}
      partEditor={({ index }) => <PartEditor locked={locked} index={index} stash={stash} academy={academy} />}
      wrap={(children) => <ImagesProvider academyId={academy.id}>{children}</ImagesProvider>}
      onSaved={onSaved} onCancel={onCancel} onStatusChange={onStatusChange}
    />
  );
}

const ASSIGNMENT_LIMITS = { maxParts: MAX_PARTS, maxQuestionsPerPart: MAX_QUESTIONS, maxQuestions: MAX_PARTS * MAX_QUESTIONS, maxChoices: MAX_CHOICES, maxPrompt: 2000, maxChoice: 500, maxInstructions: 10000 };
const KINDS = { question_sheet: "online_questions", answer_sheet: "answer_sheet", written_work: "file_upload" } as const;

/** Development only: fills a new assignment from a fixture file for review in the normal steps. */
function AssignmentFixture({ context, onLoaded }: { context: FormContext; onLoaded: () => void }) {
  const { setValue } = useFormContext<AssignmentFormValues>();
  const fixtureContext: FixtureContext = { type: "assignment", limits: ASSIGNMENT_LIMITS, levels: context.levels, levelNames: context.levelNames, tracks: context.tracks, groups: context.groups };
  function load(fixture: Fixture, place: (text: string) => string) {
    const values: Partial<AssignmentFormValues> = {
      title: fixture.title, instructions: fixture.instructions,
      // An assignment always has an audience type; an unset one stays an incomplete level audience.
      audience: fixture.audience.audience || "level", levelId: fixture.audience.levelId, trackId: fixture.audience.trackId, groupIds: fixture.audience.groupIds,
      dueDate: fixture.due?.date ?? "", dueTime: fixture.due?.time ?? "23:59",
      parts: fixture.parts.map((part): FormPart => ({
        title: part.title, instructions: part.instructions, responseMode: part.responseMode, kind: KINDS[part.kind], maxScore: "",
        questions: part.questions.map((question) => ({
          ...(part.responseMode && { modelAnswer: question.modelAnswer }),
          prompt: place(question.prompt), maxScore: question.maxScore,
          choices: question.choices.map((choice) => ({ label: place(choice.label), isCorrect: choice.isCorrect })),
        })),
      })),
    };
    onLoaded();
    for (const [key, value] of Object.entries(values)) setValue(key as keyof AssignmentFormValues, value as never, { shouldDirty: true });
  }
  return <FixtureImport context={fixtureContext} onLoad={load} />;
}
