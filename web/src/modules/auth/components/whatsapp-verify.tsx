import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import Link from "@/components/shared/link";
import { TextInput } from "@/components/shared/app-input";
import { SiWhatsapp } from "@/components/shared/brands";
import { Button } from "@/components/ui/button";
import { signIn } from "@/modules/auth/client";
import { useAuthDraft } from "@/modules/auth/components/draft-provider";
import { getSignupErrorMessage } from "@/modules/auth/errors";
import { readPendingAuthFlow, savePendingAuthFlow, type PendingInboundSignup } from "@/modules/auth/pending-flow";
import { completeSignupVerification, readSignupVerification, startSignupVerification, type SignupChallenge } from "@/modules/verification";

import { AuthFormMessage } from "./form-message";
import { AuthSubmitButton } from "./submit-button";

const POLL_MS = 3000;
// Outcomes after which this browser can only start over with a new link.
const RESTARTABLE = new Set(["expired", "locked", "superseded", "not_found"]);

/**
 * Inbound-first signup: the person sends Edra the prefilled WhatsApp message from the number they are
 * registering. Once it arrives, this browser completes the signup and signs in. The password stays in
 * memory only; if a mobile browser reloads the tab while switching to WhatsApp, the challenge resumes
 * from sessionStorage and asks only for the password after verification.
 */
export function WhatsAppSignup({ onDone }: { onDone: (phone: string, signedIn: boolean) => void }) {
  const authDraft = useAuthDraft();
  const [signup, setSignup] = useState<PendingInboundSignup | null>(
    () => authDraft.readDraft().signup ?? readPendingAuthFlow("signup")?.inboundSignup ?? null,
  );
  const challenge: SignupChallenge | null = signup?.challenge ?? null;
  const [error, setError] = useState<string | null>(null);
  const [restart, setRestart] = useState(false);
  const [signInInstead, setSignInInstead] = useState(false);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [busy, setBusy] = useState(false);
  const finishing = useRef(false);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });

  const finishWithPassword = useCallback(async (activeChallenge: SignupChallenge, password: string): Promise<"done" | "retry" | "stop"> => {
    finishing.current = true;
    const completed = await completeSignupVerification({ id: activeChallenge.id, claim: activeChallenge.claim, password });
    if (!completed.ok) {
      finishing.current = false;
      setError(getSignupErrorMessage(completed.error));
      setSignInInstead(completed.error === "already_registered" || completed.error === "completed");
      setRestart(RESTARTABLE.has(completed.error));
      return completed.error === "unavailable" ? "retry" : "stop";
    }
    const signedIn = !(await signIn({ phone: completed.data.phone, password })).error;
    authDraft.updateDraft({ signup: null });
    done.current(completed.data.phone, signedIn);
    return "done";
  }, [authDraft]);

  useEffect(() => {
    if (!challenge || needsPassword) return;
    let active = true;
    let checking = false;
    async function poll() {
      if (!active || checking || finishing.current || !challenge) return;
      checking = true;
      const result = await readSignupVerification(challenge.id, challenge.claim);
      checking = false;
      if (!active || finishing.current || !result.ok || result.data === "pending") return;
      window.clearInterval(timer);
      if (result.data !== "verified") {
        setError(getSignupErrorMessage(result.data));
        setSignInInstead(result.data === "completed");
        setRestart(RESTARTABLE.has(result.data));
        return;
      }
      const password = authDraft.readDraft().password;
      if (!password) {
        setNeedsPassword(true);
        return;
      }
      const outcome = await finishWithPassword(challenge, password);
      // A transient failure released the claim on the server: keep watching and try again.
      if (outcome === "retry" && active) setSignup((current) => (current ? { ...current, challenge: { ...current.challenge } } : null));
    }
    const timer = window.setInterval(poll, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [challenge, needsPassword, authDraft, finishWithPassword]);

  async function onSubmitPassword(event: FormEvent) {
    event.preventDefault();
    if (!challenge || busy) return;
    setError(null);
    setBusy(true);
    await finishWithPassword(challenge, passwordInput);
    setBusy(false);
  }

  async function newLink() {
    if (!signup) return;
    setBusy(true);
    setError(null);
    const result = await startSignupVerification({ phone: signup.challenge.phone, fullName: signup.fullName });
    setBusy(false);
    if (!result.ok) {
      setError(getSignupErrorMessage(result.error));
      return;
    }
    const updated: PendingInboundSignup = { ...signup, challenge: result.data };
    const pending = readPendingAuthFlow("signup");
    savePendingAuthFlow({ kind: "signup", phone: result.data.phone, nextPath: pending?.nextPath, method: "whatsapp", inboundSignup: updated });
    authDraft.updateDraft({ signup: updated });
    setRestart(false);
    setNeedsPassword(false);
    setSignup(updated);
  }

  if (!challenge) {
    return <AuthFormMessage message="No signup in progress. Go back and create your account again." />;
  }

  if (needsPassword && !restart) {
    return (
      <form className="space-y-4" onSubmit={onSubmitPassword}>
        <p className="text-center text-sm text-muted-foreground">
          Number ending in <span className="font-medium text-foreground">***{challenge.phone.slice(-4)}</span> verified. Enter your password to finish.
        </p>
        <AuthFormMessage message={error} />
        <TextInput
          label="Password"
          type="password"
          autoComplete="new-password"
          autoFocus
          required
          value={passwordInput}
          onChange={(event) => setPasswordInput(event.currentTarget.value)}
        />
        <AuthSubmitButton pending={busy} disabled={!passwordInput}>Finish account</AuthSubmitButton>
        {signInInstead && (
          <p className="text-center text-sm">
            <Link className="font-medium underline-offset-4 hover:underline" href="/auth/login">Sign in</Link>
          </p>
        )}
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-center text-sm text-muted-foreground">
        Send the WhatsApp message from your number ending in <span className="font-medium text-foreground">***{challenge.phone.slice(-4)}</span>.
      </p>
      <AuthFormMessage message={error} />
      {restart ? (
        <Button type="button" variant="outline" className="h-10 w-full gap-2" disabled={busy} onClick={newLink}>
          <SiWhatsapp aria-hidden="true" size={18} />
          {busy ? "Preparing..." : "Create a new link"}
        </Button>
      ) : (
        <>
          <Button asChild variant="outline" className="h-10 w-full gap-2">
            <a href={challenge.link} target="_blank" rel="noopener noreferrer">
              <SiWhatsapp aria-hidden="true" size={18} />
              Open WhatsApp
            </a>
          </Button>
          {!error && <p role="status" className="text-center text-sm text-muted-foreground">Waiting for your message…</p>}
        </>
      )}
      {signInInstead && (
        <p className="text-center text-sm">
          <Link className="font-medium underline-offset-4 hover:underline" href="/auth/login">Sign in</Link>
        </p>
      )}
    </div>
  );
}
