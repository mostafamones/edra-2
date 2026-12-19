import type { InvitationPreviewResult } from "../../api/invitationPreview.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest } from "../../core/scope.ts";
import type { InvitationLink } from "../../links/deepLinks.ts";
import type { PreviewState } from "./joinFlow.ts";

/**
 * The signed-out invitation screen's credential-free preview for one pending invitation: academy artwork,
 * name and open year before sign-in. Never sends a bearer. A newer invitation gets a new model.
 */
export class InvitationPreviewModel extends Model {
  state: PreviewState = { status: "loading" };

  private readonly load: (invitation: InvitationLink, signal?: AbortSignal) => Promise<InvitationPreviewResult>;
  private readonly invitation: InvitationLink;
  private readonly request = new LatestRequest();
  private disposed = false;

  constructor(invitation: InvitationLink, load: (invitation: InvitationLink, signal?: AbortSignal) => Promise<InvitationPreviewResult>) {
    super();
    this.invitation = invitation;
    this.load = load;
  }

  async start(): Promise<void> {
    if (this.disposed) return;
    const ticket = this.request.begin();
    this.state = { status: "loading" };
    this.changed();
    const result = await this.load(this.invitation, ticket.signal);
    if (this.disposed || !ticket.isCurrent()) return;
    if (result.ok) this.state = { status: "ready", preview: result.value };
    else if (result.error === "cancelled") return;
    else this.state = { status: "failed", error: result.error };
    this.changed();
  }

  retry(): void {
    if (this.state.status === "failed" && this.state.error !== "invalid") void this.start();
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
  }
}
