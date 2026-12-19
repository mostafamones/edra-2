import type { Assignment, Call, Command, Editor, Part, Reply, Target, WorkService } from "../api/work.ts";
import type { PreviewExams } from "./previewExams.ts";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const when = (h: number) => new Date(Date.now() + h * 3600000).toISOString();
function assignment(n: number): Assignment {
  return {
    id: id(n),
    title: ["Motion workbook · 90 questions", "Forces and diagrams", "Persuasive writing", "Graphing motion", "Reading comprehension"][n]!,
    dueAt: when([-4, 2, 24, 36, -36][n]!),
    started: false,
    required: true,
    blockedReason: null,
    canEdit: n !== 4,
    lesson: null,
    receipt: n === 4 ? { submittedAt: when(-38), late: false } : null,
    result: n === 4 ? { total: "18", maxScore: "20", feedback: "Strong use of evidence.", publishedAt: when(-12) } : null,
    instructions: [
      "Use your printed workbook.",
      "Answer the questions and show your working.",
      "Write a short essay about public transport.",
      "Plot the distance travelled over time.",
      "",
    ][n]!,
    answerVideos: [],
  };
}
export function previewEditor(workbook: boolean, written = false): Editor {
  // Question numbers run continuously across parts, as the server numbers them.
  let numbered = 0;
  const parts = Array.from({ length: written ? 1 : workbook ? 3 : 2 }, (_, i): Part => {
    const files = written || (!workbook && i === 1);
    const first = numbered;
    numbered += workbook ? 30 : files ? 1 : 3;
    return {
      id: id(100 + i),
      title: files ? "Written work" : ["Motion", "Acceleration", "Forces"][i]!,
      instructions: "",
      kind: files ? "file_upload" : workbook ? "answer_sheet" : "online_questions",
      responseMode: files ? "upload" : null,
      mode: files ? "files" : null,
      points: null,
      questions: Array.from({ length: workbook ? 30 : files ? 1 : 3 }, (_, j) => {
        const n = first + j + 1;
        const excluded = !workbook && !files && j === 1;
        return {
          id: id(1000 + n),
          number: n,
          prompt:
            workbook || excluded ? "" : files ? "Show your working." : j === 0 ? "Which unit measures force?" : "Which unit measures mass?",
          points: excluded ? null : "1.00",
          excluded,
          choices:
            files || excluded
              ? []
              : ["Newton", "Metre", "Kilogram", "Second"].map((label, k) => ({
                  id: id(10000 + n * 10 + k),
                  position: k + 1,
                  label: workbook ? "" : label,
                })),
        };
      }),
    };
  });
  return { recordId: id(300), generation: 1, version: 0, leaseUntil: when(1), answers: {}, files: [], parts, scoringRevision: 1 };
}
export class PreviewWork implements WorkService {
  readonly previewExams?: PreviewExams;
  constructor(exams?: PreviewExams) {
    this.previewExams = exams;
  }
  private next = 500;
  private data = new Map<string, { detail: Assignment; doc: Editor }>();
  key() {
    return id(++this.next);
  }
  private state(academy: string, n: number) {
    const key = academy + id(n);
    if (!this.data.has(key)) this.data.set(key, { detail: assignment(n), doc: previewEditor(!n, n >= 2) });
    return this.data.get(key)!;
  }
  async list(c: Call) {
    return {
      assignments: [0, 1, 2, 3, 4].map((n) => this.state(c.academyId, n).detail),
      exams: this.previewExams?.list(c.academyId) ?? [{ id: id(9), title: "Forces exam", timeLimitMinutes: 30, opensAt: when(1), closesAt: when(6), action: "not_yet_open" as const }],
      hasMore: false,
    };
  }
  private entry(c: Target) {
    return this.state(
      c.academyId,
      Math.max(
        0,
        [0, 1, 2, 3, 4].findIndex((n) => id(n) === c.assignmentId),
      ),
    );
  }
  async detail(c: Target) {
    return this.entry(c).detail;
  }
  async command(c: Target, cmd: Command): Promise<Reply> {
    const state = this.entry(c);
    const d = state.doc;
    switch (cmd.operation) {
      case "claim":
        if (state.detail.id === id(3) && !cmd.transfer) return { busy: true };
        state.detail = { ...state.detail, started: true };
        break;
      case "renew":
        return { version: d.version, leaseUntil: when(1) };
      case "save":
        state.doc = { ...d, answers: { ...d.answers, ...cmd.answers }, version: d.version + 1 };
        return { version: state.doc.version };
      case "mode": {
        // Like the server: text keeps the part's files; leaving text clears its text. Files always stay.
        const part = d.parts.find((p) => p.id === cmd.partId)!;
        if (part.mode === cmd.mode) break;
        const answers = { ...d.answers };
        if (cmd.mode === "files") for (const q of part.questions) delete answers[q.id];
        state.doc = { ...d, version: d.version + 1, answers, parts: d.parts.map((p) => (p.id === cmd.partId ? { ...p, mode: cmd.mode } : p)) };
        break;
      }
      case "register": {
        const fileId = this.key();
        state.doc = {
          ...d,
          files: [...d.files, { id: fileId, partId: cmd.partId, name: cmd.name, size: cmd.size, mime: cmd.mime, state: "pending" }],
        };
        return { fileId, url: "https://upload.invalid/preview-only" };
      }
      case "finish":
        state.doc = { ...d, files: d.files.map((f) => (f.id === cmd.fileId ? { ...f, state: "complete" } : f)) };
        break;
      case "remove":
        state.doc = { ...d, files: d.files.filter((f) => f.id !== cmd.fileId) };
        return { fileId: cmd.fileId, state: "removed" };
      case "submit":
        if (!state.detail.receipt) {
          state.detail = {
            ...state.detail,
            canEdit: false,
            receipt: { submittedAt: when(0), late: Date.parse(state.detail.dueAt!) < Date.now() },
          };
          if (state.detail.id === id(2)) throw Error("Simulated lost receipt");
        }
        return state.detail;
    }
    return state.doc;
  }
  async images() {
    return { urls: {}, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  }
  async upload() {}
}
