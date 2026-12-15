import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { SiWhatsapp } from "@/components/shared/brands";
import { IconCopy, IconSend } from "@/components/shared/icons";
import { Button } from "@/components/ui/button";
import { normalizeEgyptianPhone } from "@/lib/phone";
import { cancelParentVerification, readParentVerification, startParentVerification, type ParentChallenge } from "@/modules/verification";

import { getParentCodeErrorMessage, studentOnboardingCopy } from "../copy/student";

const POLL_MS = 3000;
const copy = studentOnboardingCopy.parentLink;

/**
 * Parent confirmation by link: the student shares a WhatsApp link, and the parent sends its prefilled
 * message from the number entered. The server binds the link to this student and that number.
 */
export function ParentLink({ phone, disabled, onStarted, onVerified, onError }: {
  phone: string;
  disabled: boolean;
  onStarted: (active: boolean) => void;
  onVerified: (phone: string) => void;
  onError: (message: string | null) => void;
}) {
  const [challenge, setChallenge] = useState<ParentChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const callbacks = useRef({ onStarted, onVerified, onError });
  useEffect(() => { callbacks.current = { onStarted, onVerified, onError }; });

  useEffect(() => {
    if (!challenge) return;
    let active = true;
    let checking = false;
    async function poll() {
      if (!active || checking || !challenge) return;
      checking = true;
      const result = await readParentVerification();
      checking = false;
      if (!active || !result.ok || result.data.status === "none" || result.data.id !== challenge.id || result.data.status === "pending") return;
      window.clearInterval(timer);
      setChallenge(null);
      callbacks.current.onStarted(false);
      if (result.data.status === "verified") callbacks.current.onVerified(result.data.phone);
      else callbacks.current.onError(getParentCodeErrorMessage(`link_${result.data.status}`));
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
  }, [challenge]);

  async function start() {
    const normalized = normalizeEgyptianPhone(phone);
    if (!normalized) {
      onError(studentOnboardingCopy.errors.invalidPhone);
      return;
    }
    setBusy(true);
    onError(null);
    const result = await startParentVerification(normalized);
    setBusy(false);
    if (!result.ok) {
      onError(getParentCodeErrorMessage(result.error));
      return;
    }
    setChallenge(result.data);
    onStarted(true);
  }

  async function cancel() {
    if (!challenge) return;
    setBusy(true);
    const result = await cancelParentVerification(challenge.id);
    setBusy(false);
    if (!result.ok) {
      onError(getParentCodeErrorMessage(result.error));
      return;
    }
    setChallenge(null);
    onStarted(false);
  }

  async function copyLink() {
    if (!challenge) return;
    try {
      await navigator.clipboard.writeText(challenge.link);
      toast.success(copy.copied);
    } catch {
      onError(copy.copyFailed);
    }
  }

  async function share() {
    if (!challenge) return;
    try {
      await navigator.share({ title: copy.shareTitle, url: challenge.link });
    } catch {
      // Dismissing the share sheet is not an error.
    }
  }

  if (!challenge) {
    return (
      <Button type="button" variant="outline" className="h-10 w-full gap-2" disabled={disabled || busy} onClick={start}>
        <SiWhatsapp aria-hidden="true" size={18} />
        {busy ? studentOnboardingCopy.phone.starting : copy.start}
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {typeof navigator !== "undefined" && "share" in navigator && (
          <Button type="button" onClick={share} className="gap-2"><IconSend className="size-4" aria-hidden="true" />{copy.share}</Button>
        )}
        <Button type="button" variant="outline" onClick={copyLink} className="gap-2"><IconCopy className="size-4" aria-hidden="true" />{copy.copy}</Button>
      </div>
      <div className="flex items-center justify-between gap-4 text-sm">
        <p role="status" className="text-muted-foreground">{copy.waiting}</p>
        <Button type="button" variant="link" className="h-auto p-0" disabled={busy} onClick={cancel}>{studentOnboardingCopy.verification.changeNumber}</Button>
      </div>
    </div>
  );
}
