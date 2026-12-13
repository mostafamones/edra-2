import { useState } from "react";
import { StudentExamAnswering } from "../src/modules/exams/student/components/answering";
import { attempt, editor } from "./exam-api";

/** The real answering session over the fixture transport. It covers the viewport like the fullscreen exam does. */
export function ExamExample() {
  const [finished, setFinished] = useState(false);
  return <div className="fixed inset-0 z-10 flex flex-col bg-background">
    {finished ? <p role="status" className="m-auto">Exam submitted</p>
      : <StudentExamAnswering academyId="preview-academy" examId="preview-exam" attempt={attempt} editor={editor} onFinished={() => setFinished(true)} />}
  </div>;
}
