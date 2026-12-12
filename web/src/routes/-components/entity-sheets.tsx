import { useState, type ReactNode } from "react";
import { SheetStackProvider, type SheetLayer } from "@/components/shared/sheet-stack";
import type { AcademyEntry } from "@/modules/academies";
import { AssessmentSheet, type AssessmentSheetTab } from "@/modules/assessments";
import { AttendanceSummary } from "@/modules/attendance";
import { ContentTaughtSection, LessonSheet, type LessonSheetTab } from "@/modules/content";
import { useCanonicalHref } from "@/modules/navigation";
import { SessionSheet } from "@/modules/sessions";
import { StudentSheet, type StudentSheetTab } from "@/modules/students";

const pick = <T extends string>(tab: string | undefined, allowed: readonly T[], fallback: T) => allowed.includes(tab as T) ? tab as T : fallback;

/** The staff portal's stacked entity sheets for one academy; keyed by academy so a scope change drops them. */
export function StaffEntitySheets({ academy, children }: { academy: AcademyEntry; children: ReactNode }) {
  return <SheetStackProvider key={academy.id} render={(layer, close) => <Layer academy={academy} layer={layer} close={close} />}>{children}</SheetStackProvider>;
}

function Layer({ academy, layer, close }: { academy: AcademyEntry; layer: SheetLayer; close: () => void }) {
  const href = useCanonicalHref();
  switch (layer.kind) {
    case "student": return <StudentLayer academy={academy} recordId={layer.recordId} tab={pick<StudentSheetTab>(layer.tab === "lessons" ? "progress" : layer.tab, ["overview", "assessments", "progress"], "overview")} base={href("/app")} opener={layer.opener} close={close} />;
    case "lesson": return <LessonSheet academyId={academy.id} lessonId={layer.lessonId} tab={pick<LessonSheetTab>(layer.tab, ["overview", "edit", "history"], "overview")} opener={layer.opener} onClose={close} />;
    case "assessment": return <AssessmentSheet academy={academy} type={layer.type} id={layer.id} tab={pick<AssessmentSheetTab>(layer.tab, ["summary", "questions", "students", "edit", "mark"], "summary")} partId={layer.partId} focus={layer.focus} opener={layer.opener} onClose={close} />;
    case "session": return <SessionSheet academy={academy} sessionId={layer.sessionId} opener={layer.opener} onClose={close}
      attendance={<AttendanceSummary academyId={academy.id} sessionId={layer.sessionId} />} lessons={<ContentTaughtSection sessionId={layer.sessionId} variant="border" />} />;
  }
}

function StudentLayer({ academy, recordId, tab: initial, base, opener, close }: { academy: AcademyEntry; recordId: string; tab: StudentSheetTab; base: string; opener: HTMLElement | null; close: () => void }) {
  const [tab, setTab] = useState(initial);
  return <StudentSheet academy={academy} recordId={recordId} base={base} opener={opener} tab={tab} onTabChange={setTab} open onOpenChange={open => { if (!open) close(); }} recordLink />;
}
