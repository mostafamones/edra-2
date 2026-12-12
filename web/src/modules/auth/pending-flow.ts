import type { SignupChallenge } from "@/modules/verification";

export type PendingAuthKind = "signup" | "recovery";

export type PendingInboundSignup = {
  fullName: string;
  challenge: SignupChallenge;
};

type PendingAuthFlow = {
  kind: PendingAuthKind;
  phone: string;
  nextPath?: string;
  /** Signup only: `whatsapp` is inbound-first (the person sends a message); absent means an outbound code. */
  method?: "code" | "whatsapp";
  /** Signup only: survives a mobile tab reload while switching to WhatsApp. Never stores the password. */
  inboundSignup?: PendingInboundSignup;
};

const STORAGE_KEY = "edra_pending_phone_auth";

export function savePendingAuthFlow(flow: PendingAuthFlow) {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(flow));
}

export function readPendingAuthFlow(kind: PendingAuthKind) {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "null") as PendingAuthFlow | null;
    return value?.kind === kind ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingAuthFlow() {
  window.sessionStorage.removeItem(STORAGE_KEY);
}
