import { createContext, useCallback, useContext, useMemo, useRef, type ReactNode } from "react";

import type { SignupChallenge } from "@/modules/verification";

/** An inbound WhatsApp signup in progress. Memory only: the claim and password never reach storage. */
export type InboundSignupDraft = { fullName: string; challenge: SignupChallenge };

type AuthDraft = {
  phone: string;
  password: string;
  signup: InboundSignupDraft | null;
};

const EMPTY: AuthDraft = { phone: "", password: "", signup: null };

type AuthDraftContextValue = {
  readDraft: () => AuthDraft;
  updateDraft: (changes: Partial<AuthDraft>) => void;
  clearDraft: () => void;
};

const AuthDraftContext = createContext<AuthDraftContextValue | null>(null);

export function AuthDraftProvider({ children }: { children: ReactNode }) {
  const draftRef = useRef<AuthDraft>(EMPTY);
  const readDraft = useCallback(() => draftRef.current, []);
  const updateDraft = useCallback((changes: Partial<AuthDraft>) => {
    draftRef.current = { ...draftRef.current, ...changes };
  }, []);
  const clearDraft = useCallback(() => {
    draftRef.current = EMPTY;
  }, []);

  const value = useMemo(() => ({ readDraft, updateDraft, clearDraft }), [readDraft, updateDraft, clearDraft]);

  return <AuthDraftContext.Provider value={value}>{children}</AuthDraftContext.Provider>;
}

export function useAuthDraft() {
  const context = useContext(AuthDraftContext);
  if (!context) throw new Error("useAuthDraft must be used within AuthDraftProvider");
  return context;
}
