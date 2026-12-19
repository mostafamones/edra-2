import type {
  AcademicNoteDetail,
  AcademicNotesFailure,
  AcademicNotesService,
} from "../../api/academicNotes.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";

export type AcademicNoteDetailState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "loading"; academyId: string; noteId: string }>
  | Readonly<{ status: "ready"; note: AcademicNoteDetail }>
  | Readonly<{ status: "withdrawn" }>
  | Readonly<{ status: "unavailable" }>
  | Readonly<{ status: "failed"; academyId: string; noteId: string; message: string }>;

export type AcademicNoteDetailModelDeps = Readonly<{
  service: AcademicNotesService;
  scope: AccountScope;
  onOpenedRead?: (noteId: string) => void;
  onRemoved?: (noteId: string) => void;
}>;

function loadErrorMessage(error: AcademicNotesFailure): string {
  if (error === "network") return "Couldn't connect. Check your internet connection and try again.";
  if (error === "rate_limited") return "Too many requests. Wait a moment and try again.";
  return "Couldn't open this note.";
}

/**
 * Shared academic note detail controller.
 * Read-only (no reactions, no student composer). Marks read on open (shared read state),
 * and immediately clears content and notifies listeners when a note is retracted or unavailable.
 */
export class AcademicNoteDetailModel extends Model {
  state: AcademicNoteDetailState = { status: "idle" };

  private readonly deps: AcademicNoteDetailModelDeps;
  private readonly openRequest = new LatestRequest();
  private disposed = false;

  constructor(deps: AcademicNoteDetailModelDeps) {
    super();
    this.deps = deps;
  }

  open(academyId: string, noteId: string): void {
    if (this.disposed || !this.deps.scope.isActive) return;
    this.state = { status: "loading", academyId, noteId };
    this.changed();
    void this.fetchNote(academyId, noteId);
  }

  retry(): void {
    if (this.disposed || this.state.status !== "failed") return;
    this.open(this.state.academyId, this.state.noteId);
  }

  close(): void {
    this.openRequest.cancel();
    this.state = { status: "idle" };
    this.changed();
  }

  dispose(): void {
    this.disposed = true;
    this.openRequest.cancel();
  }

  private async fetchNote(academyId: string, noteId: string): Promise<void> {
    const ticket = this.openRequest.begin();
    const result = await this.deps.service.open({
      scope: this.deps.scope,
      academyId,
      noteId,
      signal: ticket.signal,
    });
    if (this.disposed || !this.deps.scope.isActive || !ticket.isCurrent()) return;

    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (result.error === "not_found" || result.error === "forbidden") {
        this.state = { status: "unavailable" };
        this.deps.onRemoved?.(noteId);
        this.changed();
        return;
      }
      this.state = { status: "failed", academyId, noteId, message: loadErrorMessage(result.error) };
      this.changed();
      return;
    }

    const opened = result.value;
    if (opened.state !== "published") {
      this.state = { status: opened.state };
      this.deps.onRemoved?.(noteId);
      this.changed();
      return;
    }

    this.state = { status: "ready", note: opened };
    this.deps.onOpenedRead?.(noteId);
    this.changed();
  }
}
