import type {
  LevelId,
  ParentCodeChallenge,
  ParentCodeState,
  ParentLink,
  ParentLinkStatus,
  SetupCall,
  SetupFailure,
  SetupLevel,
  SetupResult,
  SetupService,
  SetupStatus,
} from "../api/studentSetup.ts";
import { PREVIEW_SETUP, type PreviewSetupScenario } from "./samples.ts";

const LEVELS: readonly SetupLevel[] = [
  { id: "preparatory-1", stage: "preparatory", label: "First Preparatory" },
  { id: "preparatory-2", stage: "preparatory", label: "Second Preparatory" },
  { id: "preparatory-3", stage: "preparatory", label: "Third Preparatory" },
  { id: "secondary-1", stage: "secondary", label: "First Secondary" },
  { id: "secondary-2", stage: "secondary", label: "Second Secondary" },
  { id: "secondary-3", stage: "secondary", label: "Third Secondary" },
];

type Link = { id: string; phone: string; link: string; expiresAt: number; retryAt: number; status: "pending" | "verified" | "expired" | "locked" | "superseded"; shared: boolean; checks: number; verifyAfter: number };
type Code = { id: string; phone: string; expiresAt: number; retryAt: number; open: boolean };

const ok = <T>(value: T): SetupResult<T> => ({ ok: true, value });
const fail = (error: SetupFailure, retryAfter?: number): SetupResult<never> => ({ ok: false, error, ...(retryAfter ? { retryAfter } : {}) });
const suffix = (phone: string) => phone.slice(-4);
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * A deterministic, development-only stand-in for the trusted setup service. The scenario picks the
 * starting state; parent numbers and codes follow `PREVIEW_SETUP`. Nothing leaves the device. Sharing a
 * link (through `share`) stands in for the parent sending the message.
 */
export class PreviewSetupService implements SetupService {
  private parentVerified = false;
  private levelId: LevelId | null = null;
  private methods: SetupStatus["parentMethods"] = ["whatsapp_link", "code"];
  private link: Link | null = null;
  private code: Code | null = null;
  private failLoads = 0;
  private failLevels = 0;
  private staff = false;
  private connected = 0;
  private sequence = 0;
  private readonly delayMs: number;
  private readonly now: () => number;

  constructor(scenario: PreviewSetupScenario, options: { delayMs?: number; now?: () => number } = {}) {
    this.delayMs = options.delayMs ?? 600;
    this.now = options.now ?? (() => Date.now());
    const phone = "+201112223334";
    switch (scenario) {
      case "codeOnly":
        this.methods = ["code"];
        break;
      case "interruptedLink":
        // Shared before the app closed; the parent answers after a few checks.
        this.link = { ...this.newLink(phone), shared: true, verifyAfter: 4 };
        break;
      case "interruptedCode":
        this.code = { id: this.id(), phone, expiresAt: this.now() + 600_000, retryAt: this.now() + 20_000, open: true };
        break;
      case "level":
        this.parentVerified = true;
        break;
      case "levelRetry":
        this.parentVerified = true;
        this.failLevels = 1;
        break;
      case "loadFails":
        this.failLoads = 1;
        break;
      case "staff":
        this.staff = true;
        break;
      case "done":
        this.parentVerified = true;
        this.levelId = "secondary-2";
        this.connected = 1;
        break;
      case "fresh":
        break;
    }
  }

  /** The preview's share: the parent's message "arrives" for the matching link. */
  share = async (url: string): Promise<void> => {
    if (this.link?.link === url) this.link.shared = true;
  };

  async readSetup(_call: SetupCall): Promise<SetupResult<SetupStatus>> {
    await this.wait();
    if (this.staff) return fail("student_required");
    if (this.failLoads > 0) {
      this.failLoads -= 1;
      return fail("network");
    }
    return ok({
      nextStep: !this.parentVerified ? "parent" : !this.levelId ? "level" : this.connected ? "done" : "join",
      parent: { phone: this.parentVerified ? "+201112223334" : null, verified: this.parentVerified },
      levelId: this.levelId,
      connectedAcademyCount: this.connected,
      parentMethods: this.methods,
      parentLink: this.linkStatus(),
      levels: LEVELS,
    });
  }

  async openParentLink(phone: string, _call: SetupCall): Promise<SetupResult<ParentLink>> {
    await this.wait();
    if (!this.methods.includes("whatsapp_link")) return fail("link_unavailable");
    const refused = this.refuse(phone);
    if (refused) return refused;
    if (this.link?.status === "pending") this.link.status = "superseded";
    this.link = this.newLink(phone);
    return ok({ id: this.link.id, phone, link: this.link.link, expiresAt: iso(this.link.expiresAt), retryAt: iso(this.link.retryAt) });
  }

  async readParentLink(_call: SetupCall): Promise<SetupResult<ParentLinkStatus>> {
    await this.wait();
    const link = this.link;
    if (!link) return ok({ status: "none" });
    link.checks += 1;
    const scenario = suffix(link.phone);
    if (scenario === "9999" && link.checks <= 2) return fail("network");
    if (link.status === "pending") {
      if (scenario === "4444" && link.checks >= 2) link.status = "locked";
      else if (scenario === "5555" && link.checks >= 2) link.status = "expired";
      else if (link.shared && link.checks >= link.verifyAfter) {
        link.status = "verified";
        this.parentVerified = true;
      }
    }
    return ok(this.linkStatus()!);
  }

  async withdrawParentLink(id: string, _call: SetupCall): Promise<SetupResult<boolean>> {
    await this.wait();
    if (this.link?.id !== id || this.link.status !== "pending") return ok(false);
    this.link.status = "superseded";
    return ok(true);
  }

  async sendParentCode(phone: string, _call: SetupCall): Promise<SetupResult<ParentCodeChallenge>> {
    await this.wait();
    const refused = this.refuse(phone);
    if (refused) return refused;
    if (suffix(phone) === "6666") return fail("delivery_failed");
    if (this.code && this.now() < this.code.retryAt) return fail("cooldown", Math.ceil((this.code.retryAt - this.now()) / 1000));
    this.code = { id: this.id(), phone, expiresAt: this.now() + 600_000, retryAt: this.now() + 60_000, open: true };
    return ok(this.challenge(this.code));
  }

  async readParentCode(_call: SetupCall): Promise<SetupResult<ParentCodeState>> {
    await this.wait();
    const code = this.code;
    if (!code || !code.open) return ok({ challenge: null, retryAt: code && this.now() < code.retryAt ? iso(code.retryAt) : null });
    return ok({ challenge: this.challenge(code), retryAt: iso(code.retryAt) });
  }

  async verifyParentCode(id: string, code: string, _call: SetupCall): Promise<SetupResult<null>> {
    await this.wait();
    if (this.parentVerified) return fail("setup_complete");
    if (!this.code || this.code.id !== id || !this.code.open) return fail("code_ended");
    if (code === PREVIEW_SETUP.endedCode) {
      this.code.open = false;
      return fail("code_ended");
    }
    if (code !== PREVIEW_SETUP.validCode) return fail("incorrect_code");
    this.code.open = false;
    this.parentVerified = true;
    return ok(null);
  }

  async cancelParentCode(id: string, _call: SetupCall): Promise<SetupResult<null>> {
    await this.wait();
    if (this.code?.id === id) this.code.open = false;
    return ok(null);
  }

  async chooseLevel(levelId: LevelId, _call: SetupCall): Promise<SetupResult<null>> {
    await this.wait();
    if (!this.parentVerified || (this.levelId && this.levelId !== levelId)) return fail("profile_incomplete");
    if (this.failLevels > 0) {
      // The level is saved but the answer is lost: repeating the same level is safe.
      this.failLevels -= 1;
      this.levelId = levelId;
      return fail("network");
    }
    this.levelId = levelId;
    return ok(null);
  }

  async accountPhone(_call: SetupCall): Promise<string | null> {
    return PREVIEW_SETUP.accountPhone;
  }

  private refuse(phone: string): SetupResult<never> | null {
    if (phone === PREVIEW_SETUP.accountPhone) return fail("same_phone");
    switch (suffix(phone)) {
      case "1111":
        return fail("cooldown", 30);
      case "2222":
        return fail("rate_limited", 3600);
      case "3333":
        return fail("network");
      case "7777":
        return fail("unsupported_recipient");
      default:
        return null;
    }
  }

  private newLink(phone: string): Link {
    const id = this.id();
    return {
      id,
      phone,
      link: `https://wa.me/${PREVIEW_SETUP.whatsappNumber}?text=EDRA-PREVIEW-${id.slice(-4)}`,
      expiresAt: this.now() + 10 * 60_000,
      retryAt: this.now() + 30_000,
      status: "pending",
      shared: false,
      checks: 0,
      verifyAfter: 2,
    };
  }

  private linkStatus(): ParentLinkStatus | null {
    const link = this.link;
    if (!link) return { status: "none" };
    return { status: link.status, id: link.id, phone: link.phone, expiresAt: iso(link.expiresAt), retryAt: iso(link.retryAt) };
  }

  private challenge(code: Code): ParentCodeChallenge {
    return { id: code.id, phone: code.phone, expiresAt: iso(code.expiresAt), retryAt: iso(code.retryAt) };
  }

  private id(): string {
    this.sequence += 1;
    return `00000000-0000-4000-8000-${String(this.sequence).padStart(12, "0")}`;
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }
}
