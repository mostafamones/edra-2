import { StyleSheet, View } from "react-native";

import type { AttendanceFailure, AttendanceStatus } from "../../api/attendance.ts";
import { Icon, InlineFeedback, SPACING, Text, useTheme } from "../../design";
import { MARKS } from "./present.ts";

export function AttendanceError({ kind, error, retry, refreshFailed = false }: {
  kind: "attendance" | "class";
  error: AttendanceFailure;
  retry: () => void;
  refreshFailed?: boolean;
}) {
  const unavailable = error === "not_found" || error === "forbidden" || error === "unauthenticated";
  const title = unavailable ? (kind === "class" ? "Class unavailable" : "Attendance unavailable")
    : refreshFailed ? `Couldn't refresh ${kind}` : `Couldn't load ${kind}`;
  return (
    <InlineFeedback
      tone={refreshFailed ? "warning" : "danger"}
      title={title}
      actionLabel={error === "unauthenticated" || error === "forbidden" ? undefined : "Try again"}
      onAction={retry}
    />
  );
}

export function SuspendedAttendance({ academy }: { academy?: string }) {
  return academy ? (
    <InlineFeedback title={academy} message="Online access is suspended. Contact your academy to restore access." icon="lock-password" />
  ) : (
    <InlineFeedback title="Online access suspended" message="Contact your academy to restore access." icon="lock-password" />
  );
}

export function Mark({ status }: { status: AttendanceStatus }) {
  const { colors } = useTheme();
  const info = MARKS[status];
  const color = colors.status[info.tone].foreground;
  return (
    <View style={styles.mark}>
      <Icon name={info.icon} size={15} color={color} />
      <Text variant="label" style={{ color }}>{info.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { flexDirection: "row", alignItems: "center", gap: SPACING.xxs },
});
