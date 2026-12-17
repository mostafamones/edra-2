import type {
  CommandReply,
  ExamAnswer,
  ExamAttemptState,
  ExamCall,
  ExamCommand,
  ExamDeparture,
  ExamOverview,
  ExamPart,
  ExamReview,
  ExamsService,
  ExamSubmission,
} from "../api/exams.ts";
import { ExamFlow, type FlowDeps } from "../features/exams/flow.ts";
import { memoryJournal, memoryTokens } from "../features/exams/journal.ts";
import type { ExamUploadFile, ExamUploadsService, ExamUploadType } from "../api/examUploads.ts";

const id = (suffix: string | number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
const at = (minutes = 0) => new Date(Date.now() + minutes * 60000).toISOString();
const graph =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAABGCAAAAABuucBuAAABB0lEQVR42u3Zuw3DQAyD4UzB/Zd0nyZFbN9DkhGSAfRP8FUHSfc6zHs1sIENjAIBHxWsgQB8gfhkCcRXdsAxzgQ4xxkAsdZpgXucEhjCqYBhnAKYwrGBaRwTiJKOBCzjHgFRiDluUXAPgBxcHQjeo1kBguirAKm+ApDrywPJvjQQ7KksCaT7ckDwfSmgwpcBSnwJoMYXB0K0lgaBUPmCQJ0vBhT6QkClLwKE9Ky0BULr2wLVvh1Q7tsA9b41EAZ36wUQDr4F0MM3B5r4pkAX3wwIm3+nMdDHNwTCyDcCWvkGQC/fHWjmuwHNeFcg7HxnoKHvBHT0XYGHO9CpvwOa1sAGNrCBP+4NW8AMSgGAWv4AAAAASUVORK5CYII=";
const parts: ExamPart[] = [
  {
    id: id(51),
    title: "Motion",
    kind: "question_sheet",
    instructions: "",
    questions: [
      {
        id: id(61),
        partId: id(51),
        number: 1,
        points: "2.00",
        prompt: `When is the object stationary on this distance–time graph? {{image:${id(41)}}}`,
        excluded: false,
        kind: "question_sheet",
        choices: ["First segment", "Middle segment", "Last segment"].map((label, index) => ({ id: id(71 + index), label })),
      },
      { id: id(62), partId: id(51), number: 2, prompt: "", excluded: true, kind: "question_sheet", choices: [] },
      {
        id: id(63),
        partId: id(51),
        number: 3,
        points: "2.00",
        prompt: "Which unit measures speed?",
        excluded: false,
        kind: "question_sheet",
        choices: ["m/s", "N", "m/s²"].map((label, index) => ({ id: id(74 + index), label })),
      },
    ],
  },
  {
    id: id(52),
    title: "Written work",
    instructions: "",
    kind: "written_work",
    questions: [
      {
        id: id(64),
        partId: id(52),
        number: 4,
        points: "6.00",
        prompt: "A cyclist covers 60 m in 12 seconds. Calculate the average speed and show your working.",
        excluded: false,
        kind: "written_work",
        choices: [],
      },
    ],
  },
];
const scenarios = [
  ["b1", "Motion exam"],
  ["b4", "Forces · departure warnings"],
  ["b5", "Energy · interrupted submission"],
  ["b6", "Waves · open elsewhere"],
  ["b3", "Reading exam"],
  ["b7", "Optics · awaiting result"],
  ["b8", "Light · review locked"],
  ["b9", "Motion · corrected result"],
] as const;
type State = {
  attempt: ExamAttemptState | null;
  submission: ExamSubmission | null;
  answers: Record<string, ExamAnswer>;
  departures: ExamDeparture[];
  files: Map<string, ExamUploadFile>;
};
export class PreviewExams implements ExamsService {
  private readonly journal = memoryJournal();
  private readonly tokens = memoryTokens();
  createFlow(call: FlowDeps["call"], extra?: Pick<FlowDeps, "attachments">) {
    return new ExamFlow({ call, service: this, journal: this.journal, tokens: this.tokens, ...extra });
  }
  simulateDeparture(examId: string) {
    return examId === id("b4");
  }
  private sequence = 900;
  private states = new Map<string, State>();
  newId() {
    return id(++this.sequence);
  }
  private files(call: ExamCall) {
    const data = this.state(call.academyId, call.examId);
    if (!call.scope.isActive || call.signal?.aborted || data.submission || !data.attempt) throw Error("No active preview");
    return data.files;
  }
  readonly uploads: ExamUploadsService = {
    newKey: () => this.newId(),
    list: async (call) => [...this.files(call).values()],
    register: async (call, _fence, input) => {
      const { key, name, size, mime, partId } = input;
      const files = this.files(call);
      if (!files.has(key)) files.set(key, { id: key, name, size, mime: mime as ExamUploadType, state: "pending", partId, createdAt: at() });
      return { fileId: key, url: "https://upload.invalid/preview-only" };
    },
    upload: async () => {},
    finish: async (call, _fence, fileId) => {
      const files = this.files(call);
      const file = files.get(fileId);
      if (!file) throw Error("File not found");
      const complete = { ...file, state: "complete" as const };
      files.set(fileId, complete);
      return complete;
    },
    remove: async (call, _fence, fileId) => {
      this.files(call).delete(fileId);
    },
  };
  private state(academyId: string, examId: string) {
    const key = `${academyId}/${examId}`;
    let value = this.states.get(key);
    if (!value) {
      const submitted = [id("b7"), id("b8"), id("b9")].includes(examId);
      value = {
        attempt: null,
        answers: {},
        departures: [],
        files: new Map(),
        submission: submitted ? { source: "online", reason: "submitted", submittedAt: at(-150), processedAt: at(-150) } : null,
      };
      this.states.set(key, value);
    }
    return value;
  }
  private detail(academyId: string, examId: string): ExamOverview {
    const { attempt, submission } = this.state(academyId, examId);
    const corrected = examId === id("b9"),
      upcoming = examId === id("b3");
    const end = corrected ? -90 : upcoming ? 180 : 45;
    return {
      examId,
      title: scenarios.find(([suffix]) => id(suffix) === examId)?.[1] ?? "Motion exam",
      instructions: "Answer each question. Show your working in the written part.",
      timeLimitMinutes: 30,
      opensAt: at(upcoming ? 60 : -180),
      closesAt: at(end),
      actualClosesAt: at(end + 2),
      serverNow: at(),
      phase: corrected ? "closed" : upcoming ? "scheduled" : "open",
      action: submission ? "submitted" : upcoming ? "not_yet_open" : attempt ? "resume" : "start",
      attempt,
      submission,
      result:
        corrected || examId === id("b8")
          ? { total: "8", maxScore: "10", publishedAt: at(-100), corrected, correctedAt: corrected ? at(-30) : null }
          : null,
    };
  }
  list(academy: string) {
    return scenarios.map(([suffix]) => {
      const { examId, title, action, opensAt, closesAt, timeLimitMinutes } = this.detail(academy, id(suffix));
      return { id: examId, title, action, opensAt, closesAt, timeLimitMinutes };
    });
  }
  async overview(call: ExamCall) {
    return this.detail(call.academyId, call.examId);
  }
  async review(call: ExamCall): Promise<ExamReview> {
    const base = { accountId: call.scope.userId, serverNow: at() };
    if (call.examId !== id("b9")) return { ...base, status: "unavailable", reason: "awaiting_closure" };
    return {
      ...base,
      status: "available",
      source: "online",
      notes: "",
      parts: parts.map((part) => ({
        ...part,
        questions: part.questions.map((item) => ({
          id: item.id,
          number: item.number,
          prompt: item.prompt,
          kind: item.kind,
          choices: item.choices,
          excluded: item.excluded,
          answer: item.excluded
            ? { state: "blank" }
            : item.number === 4
              ? { state: "text", text: "60 ÷ 12 = 5 m/s" }
              : { state: "choice", choiceId: item.choices[0]!.id },
          correctChoiceId: item.number === 1 ? id(72) : item.number === 3 ? id(74) : null,
          modelAnswer:
            item.number === 4
              ? "Average speed = distance ÷ time = 5 m/s."
              : item.number === 1
                ? "Distance stays constant along the flat segment."
                : "",
        })),
      })),
    };
  }
  async images() {
    return { kind: "urls" as const, urls: { [id(41)]: graph }, expiresAt: at(5) };
  }
  async reviewImages(call: ExamCall) {
    return call.examId === id("b9") ? this.images() : { kind: "unavailable" as const };
  }
  async command<Cmd extends ExamCommand>(call: ExamCall, command: Cmd): Promise<CommandReply<Cmd>> {
    return this.run(call, command) as CommandReply<Cmd>;
  }
  private run(call: ExamCall, command: ExamCommand) {
    const data = this.state(call.academyId, call.examId);
    const accountId = call.scope.userId;
    const editor = { generation: 1, expiresAt: at(2), heartbeatSeconds: 30, leaseSeconds: 120 };
    const claim =
      call.examId === id("b6")
        ? { status: "busy", kind: "busy", retryAfter: 30 }
        : { status: "claimed", kind: "claimed", token: id(99), ...editor };
    if (command.operation === "enter" && !data.attempt)
      data.attempt = {
        id: this.newId(),
        startedAt: at(),
        deadlineAt: at(30),
        cutoffAt: at(30),
        departureCount: 0,
        answersVersion: 0,
        finalizedAt: null,
        finalizationReason: null,
        superseded: false,
      };
    if (!data.attempt) throw Error("No preview attempt");
    const brief = () => ({ serverNow: at(), attempt: data.attempt!, excludedQuestionIds: [id(62)] });
    const terminal = () => ({ ...brief(), accountId, submission: data.submission });
    if (data.submission) return { kind: "finalized", state: terminal(), replayed: true };
    function finish(reason: "submitted" | "kicked" | "timer") {
      data.submission = { source: "online", reason, submittedAt: at(), processedAt: at() };
      data.attempt = { ...data.attempt!, finalizedAt: at(), finalizationReason: reason };
    }
    if (Date.parse(data.attempt.cutoffAt) <= Date.now()) {
      finish("timer");
      return { kind: "finalized", state: terminal() };
    }
    switch (command.operation) {
      case "enter":
        return { attempt: data.attempt, active: true, editor: claim };
      case "claim":
        return claim;
      case "read":
        return {
          kind: "state",
          state: {
            ...brief(),
            accountId,
            title: this.detail(call.academyId, call.examId).title,
            instructions: "",
            editor,
            parts,
            answers: { ...data.answers },
            departures: [...data.departures],
          },
        };
      case "renew":
        return { kind: "renewed", expiresAt: editor.expiresAt, state: brief() };
      case "release":
        return { kind: "released" };
      case "save":
        for (const patch of command.answers) data.answers[patch.questionId] = { choiceId: null, text: null, ...patch };
        data.attempt = { ...data.attempt, answersVersion: data.attempt.answersVersion + 1 };
        return { kind: "saved", replayed: false, answersVersion: data.attempt.answersVersion, state: brief() };
      case "submit":
        finish("submitted");
        if (call.examId === id("b5")) throw Error("Preview receipt interrupted");
        return { kind: "submitted", replayed: false, state: terminal() };
      case "departure": {
        const duplicate = data.departures.find((event) => event.eventId === command.eventId);
        if (duplicate) return { kind: "duplicate", departure: duplicate, state: brief() };
        const eligible = parts.flatMap((part) => part.questions).filter((item) => !item.excluded);
        const ordinal = data.departures.length + 1;
        const departure: ExamDeparture = {
          eventId: command.eventId,
          ordinal,
          questionId: command.questionId,
          outcome: ordinal === 3 ? "kicked" : "warned",
          nextQuestionId: eligible[eligible.findIndex((item) => item.id === command.questionId) + 1]?.id ?? command.questionId,
        };
        data.departures.push(departure);
        data.attempt = { ...data.attempt, departureCount: ordinal };
        if (ordinal === 3) finish("kicked");
        return { kind: departure.outcome, departure, state: ordinal === 3 ? terminal() : brief() };
      }
    }
  }
}
