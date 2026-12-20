import { AddNote } from "../src/modules/notes/trigger";
import { NoteProvider } from "../src/modules/notes/provider";
import { saveInput } from "../src/modules/notes/model";

const academyId = "a0000000-0000-4000-8000-000000000001";
const student = { id: "b0000000-0000-4000-8000-000000000001", label: "Ali Hassan", level: "Secondary 2", code: "S-042", groupName: "Group A" };
const session = { id: "c0000000-0000-4000-8000-000000000001", title: "Group A", startedAt: "2026-12-18T14:00:00Z" };

export const noteStudents = async () => [student];
export const listNotes = async () => [];
export const deleteNote = async () => true;
export const createNote = async ({ data }: { data: unknown }) => {
  const saved = saveInput.parse(data);
  window.dispatchEvent(new CustomEvent("preview-note", { detail: saved.note }));
  return null;
};

export function NotesExample() {
  return <NoteProvider academyId={academyId}>
    <main className="page-shell">
      <div className="flex items-center justify-between"><h1>{session.title}</h1><AddNote name={session.title} target={{ session }} /></div>
      <ul><li className="flex items-center justify-between">{student.label}
        <AddNote compact reveal name={student.label} target={{ studentId: student.id, record: { kind: "session", id: session.id, label: session.title } }} />
      </li></ul>
      <AddNote target={{ record: { kind: "exam", id: "d0000000-0000-4000-8000-000000000001", label: "Term exam" } }} />
    </main>
  </NoteProvider>;
}
