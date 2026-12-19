import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  OLD_NUMBER_UNREACHABLE,
  displayPhone,
  endsContactOperation,
  failureMessage,
  type AccountService,
  type ContactOperation,
  type ContactPurpose,
  type ContactsSnapshot,
} from "../../api/account.ts";
import { normalizeEgyptianPhone } from "../../auth/phone.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, InlineFeedback, RADII, SPACING, Sheet, SkeletonBlock, Text, TextField, useTheme } from "../../design/index.ts";
import { CodeField } from "../registration/CodeField.tsx";
import { AccountFrame, AccountHeader } from "./AccountHeader.tsx";
import type { ProfileModel } from "./profileModel.ts";

function useCooldown(retryAt: string | null): number {
  const remaining = (iso: string | null) => {
    if (!iso) return 0;
    const ms = Date.parse(iso) - Date.now();
    return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0;
  };
  const [seconds, setSeconds] = useState(() => remaining(retryAt));
  useEffect(() => {
    setSeconds(remaining(retryAt));
    if (!retryAt) return;
    const timer = setInterval(() => {
      const next = remaining(retryAt);
      setSeconds(next);
      if (next === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  return seconds;
}

export function PhoneNumbersScreen({
  model,
  service,
  scope,
  onBack,
}: {
  model: ProfileModel;
  service: AccountService;
  scope: AccountScope;
  onBack: () => void;
}) {
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ContactsSnapshot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activePurpose, setActivePurpose] = useState<ContactPurpose | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (!scope.isActive) return;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    const res = await service.contactsStatus({ scope });
    if (!scope.isActive) return;
    setLoading(false);
    setRefreshing(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      return;
    }
    setSnapshot(res.value);
    model.applyPhones(res.value.loginPhone, res.value.parentPhone);
  }, [model, scope, service]);

  useEffect(() => {
    void load(false);
  }, [load]);

  const operationFor = (purpose: ContactPurpose): ContactOperation | null =>
    snapshot?.operations.find((op) => op.purpose === purpose) ?? null;

  const loginOp = operationFor("login_phone");
  const parentOp = operationFor("parent_phone");

  return (
    <AccountFrame refreshing={refreshing} onRefresh={loading ? undefined : () => void load(true)}>
      <AccountHeader title="Phone numbers" onBack={onBack} backLabel="Back to Profile" />

      {notice ? <InlineFeedback tone="success" title={notice} /> : null}
      {error ? <InlineFeedback tone="danger" title={error} actionLabel="Try again" onAction={() => void load(false)} /> : null}

      {loading ? (
        <View style={styles.list}>
          <SkeletonBlock height={88} width="100%" />
          <SkeletonBlock height={88} width="100%" />
        </View>
      ) : snapshot ? (
        <View style={styles.list}>
          <PhoneCard
            label="Account phone"
            phone={displayPhone(snapshot.loginPhone) ?? "Not set"}
            actionLabel={loginOp ? "Resume change" : "Change"}
            borderColor={colors.border}
            onPress={() => {
              setNotice(null);
              setActivePurpose("login_phone");
            }}
          />
          {snapshot.parentPhone !== null || parentOp ? (
            <PhoneCard
              label="Parent phone"
              phone={displayPhone(snapshot.parentPhone) ?? "Not set"}
              actionLabel={parentOp ? "Resume change" : "Change"}
              borderColor={colors.border}
              onPress={() => {
                setNotice(null);
                setActivePurpose("parent_phone");
              }}
            />
          ) : null}
        </View>
      ) : null}

      <ContactChangeSheet
        purpose={activePurpose}
        initialOperation={activePurpose ? operationFor(activePurpose) : null}
        service={service}
        scope={scope}
        onClose={() => setActivePurpose(null)}
        onCompleted={async (purpose) => {
          setActivePurpose(null);
          if (purpose === "login_phone") await service.refreshSession();
          setNotice(purpose === "login_phone" ? "Account phone updated." : "Parent phone updated.");
          await load(true);
        }}
        onRefresh={() => void load(true)}
      />
    </AccountFrame>
  );
}

function PhoneCard({
  label,
  phone,
  actionLabel,
  borderColor,
  onPress,
}: {
  label: string;
  phone: string;
  actionLabel: string;
  borderColor: string;
  onPress: () => void;
}) {
  return (
    <View style={[styles.card, { borderColor }]}>
      <View style={styles.cardBody}>
        <Text variant="label" tone="muted">
          {label}
        </Text>
        <Text variant="section" style={styles.phoneText}>
          {phone}
        </Text>
      </View>
      <Button
        label={actionLabel}
        accessibilityLabel={`${actionLabel} ${label.toLowerCase()}`}
        variant="secondary"
        size="sm"
        onPress={onPress}
      />
    </View>
  );
}

function ContactChangeSheet({
  purpose,
  initialOperation,
  service,
  scope,
  onClose,
  onCompleted,
  onRefresh,
}: {
  purpose: ContactPurpose | null;
  initialOperation: ContactOperation | null;
  service: AccountService;
  scope: AccountScope;
  onClose: () => void;
  onCompleted: (purpose: ContactPurpose) => Promise<void>;
  onRefresh: () => void;
}) {
  const [operation, setOperation] = useState<ContactOperation | null>(initialOperation);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    setOperation(initialOperation);
    setPhone("");
    setCode("");
    setError(null);
    setUnreachable(false);
  }, [purpose, initialOperation]);

  const cooldown = useCooldown(operation?.retryAt ?? null);
  const title = purpose === "parent_phone" ? "Change parent phone" : "Change account phone";

  const handleStart = async () => {
    if (!purpose) return;
    setError(null);
    const normalized = normalizeEgyptianPhone(phone);
    if (!normalized) {
      setError("Enter a valid Egyptian mobile number.");
      return;
    }
    setBusy(true);
    const res = await service.contactAction({ action: "start", purpose, phone: normalized }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      return;
    }
    if (res.value.kind === "operation") {
      setOperation(res.value.operation);
      setCode("");
      if (res.value.sendError) {
        setError("Couldn’t send the verification code. Try again.");
        if (res.value.operation.stage === "old") setUnreachable(true);
      }
      onRefresh();
    }
  };

  const handleVerify = async () => {
    if (!operation || !purpose) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    setError(null);
    setBusy(true);
    const res = await service.contactAction({ action: "verify", operationId: operation.id, code: digits }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      if (operation.stage === "old" && (res.error.reason === "locked" || res.error.reason === "delivery_failed")) {
        setUnreachable(true);
      }
      if (endsContactOperation(res.error.reason)) {
        setOperation(null);
        setCode("");
        onRefresh();
      }
      return;
    }
    if (res.value.kind === "completed") {
      await onCompleted(purpose);
      return;
    }
    if (res.value.kind === "operation") {
      setOperation(res.value.operation);
      setCode("");
      setUnreachable(false);
      if (res.value.sendError) setError("Couldn’t send the code to the new number. Try again.");
      onRefresh();
    }
  };

  const handleResend = async () => {
    if (!operation) return;
    setError(null);
    setBusy(true);
    const res = await service.contactAction({ action: "resend", operationId: operation.id }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      if (operation.stage === "old") setUnreachable(true);
      if (endsContactOperation(res.error.reason)) {
        setOperation(null);
        onRefresh();
      }
      return;
    }
    if (res.value.kind === "operation") {
      setOperation(res.value.operation);
      if (res.value.sendError) setError("Couldn’t send the code. Try again.");
      onRefresh();
    }
  };

  const handleComplete = async () => {
    if (!operation || !purpose) return;
    setError(null);
    setBusy(true);
    const res = await service.contactAction({ action: "complete", operationId: operation.id }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setError(failureMessage(res.error));
      if (endsContactOperation(res.error.reason)) {
        setOperation(null);
        onRefresh();
      }
      return;
    }
    await onCompleted(purpose);
  };

  const handleCancel = async () => {
    if (!operation) {
      onClose();
      return;
    }
    setBusy(true);
    await service.contactAction({ action: "cancel", operationId: operation.id }, { scope });
    if (!scope.isActive) return;
    setBusy(false);
    setOperation(null);
    setCode("");
    setError(null);
    onRefresh();
    onClose();
  };

  return (
    <Sheet visible={Boolean(purpose)} title={title} onClose={onClose} dismissDisabled={busy} scrollable>
      <View style={styles.sheetBody}>
        {error ? <InlineFeedback tone="danger" title={error} /> : null}
        {unreachable ? <InlineFeedback tone="warning" title={OLD_NUMBER_UNREACHABLE} /> : null}

        {!operation ? (
          <>
            <TextField
              label="New mobile number"
              value={phone}
              onChangeText={(text) => {
                setPhone(text);
                setError(null);
              }}
              keyboardType="phone-pad"
              placeholder="01XXXXXXXXX"
              editable={!busy}
            />
            <Button label={busy ? "Sending code…" : "Continue"} fullWidth loading={busy} disabled={busy || !phone.trim()} onPress={() => void handleStart()} />
          </>
        ) : operation.stage === "verified" ? (
          <>
            <Text variant="body" tone="muted">
              Both numbers are verified. Confirm to save {displayPhone(operation.newPhone) ?? operation.newPhone}.
            </Text>
            <Button label={busy ? "Saving…" : "Save new number"} fullWidth loading={busy} onPress={() => void handleComplete()} />
            <Button label="Cancel change" variant="ghost" fullWidth disabled={busy} onPress={() => void handleCancel()} />
          </>
        ) : (
          <>
            <Text variant="bodyStrong">
              {operation.stage === "old" ? "Step 1 of 2 · Verify current number" : "Step 2 of 2 · Verify new number"}
            </Text>
            <Text variant="body" tone="muted">
              Enter the 6-digit code sent to ••••{operation.recipientLast4}.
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
              onPress={() => void handleResend()}
            />
            <Button label="Cancel change" variant="ghost" fullWidth disabled={busy} onPress={() => void handleCancel()} />
          </>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: SPACING.sm },
  card: {
    borderWidth: 1,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  cardBody: { flex: 1, gap: 4 },
  phoneText: { fontVariant: ["tabular-nums"] },
  sheetBody: { gap: SPACING.md, paddingBottom: SPACING.md },
});
