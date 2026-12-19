import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  DELETE_CONFIRMATION,
  endsPasswordChallenge,
  failureMessage,
  type AccountService,
  type PasswordChallenge,
} from "../../api/account.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, Hairline, InlineFeedback, SPACING, Sheet, Text, TextField } from "../../design/index.ts";
import { HOME_INSET } from "../home/HomeChrome.tsx";
import { CodeField } from "../registration/CodeField.tsx";
import { AccountFrame, AccountHeader } from "./AccountHeader.tsx";
import { AccountRow } from "./AccountRow.tsx";

function useCooldown(retryAt: string | null): number {
  const calc = (iso: string | null) => {
    if (!iso) return 0;
    const ms = Date.parse(iso) - Date.now();
    return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0;
  };
  const [seconds, setSeconds] = useState(() => calc(retryAt));
  useEffect(() => {
    setSeconds(calc(retryAt));
    if (!retryAt) return;
    const timer = setInterval(() => {
      const next = calc(retryAt);
      setSeconds(next);
      if (next === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  return seconds;
}

export function SecurityScreen({
  service,
  scope,
  onBack,
  onAccountDeleted,
}: {
  service: AccountService;
  scope: AccountScope;
  onBack: () => void;
  onAccountDeleted: () => Promise<void> | void;
}) {
  const [passwordSheet, setPasswordSheet] = useState(false);
  const [deleteSheet, setDeleteSheet] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <AccountFrame>
      <AccountHeader title="Security" onBack={onBack} backLabel="Back to Profile" />

      {notice ? <InlineFeedback tone="success" title={notice} /> : null}

      <View>
        <AccountRow
          title="Change password"
          icon="lock-password"
          showChevron
          showDivider
          onPress={() => {
            setNotice(null);
            setPasswordSheet(true);
          }}
        />
        <AccountRow
          title="Delete account"
          icon="delete-02"
          tone="destructive"
          showChevron
          onPress={() => {
            setNotice(null);
            setDeleteSheet(true);
          }}
        />
      </View>

      <PasswordChangeSheet
        visible={passwordSheet}
        service={service}
        scope={scope}
        onClose={() => setPasswordSheet(false)}
        onChanged={() => {
          setPasswordSheet(false);
          setNotice("Password updated. Other devices were signed out.");
        }}
      />

      <DeleteAccountSheet
        visible={deleteSheet}
        service={service}
        scope={scope}
        onClose={() => setDeleteSheet(false)}
        onDeleted={async () => {
          setDeleteSheet(false);
          await onAccountDeleted();
        }}
      />
    </AccountFrame>
  );
}

type PasswordStep = "request" | "verify" | "password";

function PasswordChangeSheet({
  visible,
  service,
  scope,
  onClose,
  onChanged,
}: {
  visible: boolean;
  service: AccountService;
  scope: AccountScope;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [step, setStep] = useState<PasswordStep>("request");
  const [challenge, setChallenge] = useState<PasswordChallenge | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cooldown = useCooldown(challenge?.retryAt ?? null);

  const reset = () => {
    setStep("request");
    setChallenge(null);
    setCode("");
    setPassword("");
    setConfirm("");
    setError(null);
  };

  useEffect(() => {
    if (!visible) reset();
  }, [visible]);

  const handleRequest = async () => {
    setError(null);
    setBusy(true);
    const res = await service.passwordAction({ action: "request" }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      return;
    }
    if (res.value.kind === "challenge") {
      setChallenge(res.value.challenge);
      setCode("");
      setStep("verify");
    }
  };

  const handleVerify = async () => {
    if (!challenge) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    setError(null);
    setBusy(true);
    const res = await service.passwordAction({ action: "verify", challengeId: challenge.id, code: digits }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      if (endsPasswordChallenge(res.error.reason)) reset();
      return;
    }
    if (res.value.kind === "verified") {
      setStep("password");
    }
  };

  const handleComplete = async () => {
    if (!challenge) return;
    if (password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setError(null);
    setBusy(true);
    const res = await service.passwordAction({ action: "complete", challengeId: challenge.id, password }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      if (endsPasswordChallenge(res.error.reason)) reset();
      return;
    }
    onChanged();
  };

  const handleCancel = async () => {
    if (challenge) {
      setBusy(true);
      await service.passwordAction({ action: "cancel", challengeId: challenge.id }, { scope });
      if (!scope.isActive) return;
      setBusy(false);
    }
    onClose();
  };

  return (
    <Sheet visible={visible} title="Change password" onClose={onClose} dismissDisabled={busy} scrollable>
      <View style={styles.sheetBody}>
        {error ? <InlineFeedback tone="danger" title={error} /> : null}

        {step === "request" ? (
          <>
            <Text variant="body" tone="muted">
              We’ll send a verification code to your current account phone. Updating your password signs out all other devices.
            </Text>
            <Button label={busy ? "Sending code…" : "Send verification code"} fullWidth loading={busy} onPress={() => void handleRequest()} />
          </>
        ) : step === "verify" ? (
          <>
            <Text variant="body" tone="muted">
              Enter the 6-digit code sent to ••••{challenge?.phoneLast4 ?? ""}.
            </Text>
            <CodeField
              value={code}
              onChangeText={(text) => {
                setCode(text.replace(/\D/g, "").slice(0, 6));
                setError(null);
              }}
              disabled={busy}
            />
            <Button label={busy ? "Verifying…" : "Verify code"} fullWidth loading={busy} disabled={busy || code.length !== 6} onPress={() => void handleVerify()} />
            <Button
              label={cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
              variant="secondary"
              fullWidth
              disabled={busy || cooldown > 0}
              onPress={() => void handleRequest()}
            />
            <Button label="Cancel" variant="ghost" fullWidth disabled={busy} onPress={() => void handleCancel()} />
          </>
        ) : (
          <>
            <TextField
              label="New password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                setError(null);
              }}
              passwordToggle
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              editable={!busy}
            />
            <TextField
              label="Confirm password"
              value={confirm}
              onChangeText={(text) => {
                setConfirm(text);
                setError(null);
              }}
              passwordToggle
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              editable={!busy}
            />
            <Button
              label={busy ? "Updating…" : "Update password"}
              fullWidth
              loading={busy}
              disabled={busy || !password || !confirm}
              onPress={() => void handleComplete()}
            />
            <Button label="Cancel" variant="ghost" fullWidth disabled={busy} onPress={() => void handleCancel()} />
          </>
        )}
      </View>
    </Sheet>
  );
}

function DeleteAccountSheet({
  visible,
  service,
  scope,
  onClose,
  onDeleted,
}: {
  visible: boolean;
  service: AccountService;
  scope: AccountScope;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setConfirmation("");
      setError(null);
    }
  }, [visible]);

  const matches = confirmation.trim().toLowerCase() === DELETE_CONFIRMATION;

  const handleDelete = async () => {
    if (!matches || busy) return;
    setError(null);
    setBusy(true);
    const res = await service.deleteAccount(confirmation.trim(), { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      return;
    }
    await onDeleted();
  };

  return (
    <Sheet visible={visible} title="Delete account" onClose={onClose} dismissDisabled={busy} scrollable>
      <View style={styles.sheetBody}>
        <Text variant="body" tone="muted">
          This permanently erases your personal profile, photo, phone numbers and sign-in access, and signs you out everywhere. Academy records remain anonymized as “Deleted user”.
        </Text>
        <View style={styles.bleed}>
          <Hairline />
        </View>
        <Text variant="label">
          Type “{DELETE_CONFIRMATION}” to confirm
        </Text>
        <TextField
          label="Confirmation"
          value={confirmation}
          onChangeText={(text) => {
            setConfirmation(text);
            setError(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
        />
        {error ? <InlineFeedback tone="danger" title={error} /> : null}
        <Button
          label={busy ? "Deleting…" : "Delete account"}
          variant="destructive"
          fullWidth
          loading={busy}
          disabled={!matches || busy}
          onPress={() => void handleDelete()}
        />
        <Button label="Cancel" variant="secondary" fullWidth disabled={busy} onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheetBody: { gap: SPACING.md, paddingBottom: SPACING.md },
  bleed: { marginHorizontal: -HOME_INSET },
});
