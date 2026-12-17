import { Alert, StyleSheet, View } from "react-native";

import { Button, SPACING, Text } from "../../../design/index.ts";
import { Reported } from "../../work/draft.ts";
import { CaptureError } from "../../work/written/capture.ts";
import { WrittenCapture } from "../../work/written/WrittenCapture.tsx";
import { examPresentations } from "./exemption.ts";
import { AttachRefused, UPLOAD_MESSAGES, type ExamUploads, type UploadRow } from "./model.ts";

const STATUS: Record<UploadRow["status"], string> = {
  attached: "Attached",
  incomplete: "Upload incomplete",
  queued: "Waiting…",
  uploading: "Uploading…",
  checking: "Checking file…",
  failed: "Not attached",
  removing: "Removing…",
};

type Props = {
  uploads: ExamUploads;
  /** The Written Work part the files belong to (shared by all its questions). */
  partId: string;
  /** Editing is paused or the attempt is finished: rows stay visible, nothing changes. */
  disabled: boolean;
};

/**
 * Files for one exam Written Work part: the Files/Photos/Camera/Scan sources of assignment Written Work (each launch
 * exempt from departure detection) and one row per live file with Retry and Remove. Files add to the part's typed
 * answers; there is no mode switch in exams.
 */
export function ExamUploadsPanel({ uploads, partId, disabled }: Props) {
  const rows = uploads.rows(partId);
  const full = uploads.full(partId);
  const confirmRemove = (row: UploadRow) =>
    Alert.alert(`Remove ${row.name}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          void uploads.remove(row.id).then((problem) => {
            if (problem && problem !== "editor_lost" && problem !== "finalized") Alert.alert(UPLOAD_MESSAGES[problem]);
          });
        },
      },
    ]);
  return (
    <View style={styles.group} accessibilityLabel="Files for this part">
      {uploads.loadError && (
        <View style={styles.row}>
          <Text accessibilityRole="alert" tone="destructive">{UPLOAD_MESSAGES[uploads.loadError]}</Text>
          <Button label="Try again" variant="secondary" size="sm" disabled={disabled} onPress={() => void uploads.refresh()} />
        </View>
      )}
      {rows.map((row) => (
        <View key={row.id} style={styles.group}>
          <View style={styles.row}>
            <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
            <Text tone="muted" accessibilityLiveRegion="polite">{STATUS[row.status]}</Text>
            {row.retryable && (
              <Button label="Retry" accessibilityLabel={`Retry ${row.name}`} variant="secondary" size="sm" disabled={disabled}
                onPress={() => uploads.retry(row.id)} />
            )}
            {row.status !== "uploading" && row.status !== "checking" && row.status !== "removing" && (
              <Button label="Remove" accessibilityLabel={`Remove ${row.name}`} variant="ghost" size="sm" disabled={disabled}
                onPress={() => confirmRemove(row)} />
            )}
          </View>
          {row.problem && <Text accessibilityRole="alert" tone="destructive">{row.problem}</Text>}
        </View>
      ))}
      <WrittenCapture
        disabled={disabled}
        full={full}
        present={(kind) => examPresentations.begin(kind)}
        pages={uploads.pages(partId)}
        onPages={(update) => uploads.setPages(partId, update)}
        accepted={uploads.acceptedScans(partId) + rows.filter((row) => row.status === "attached").length}
        onAttach={async (file, source) => {
          try {
            await uploads.attach(partId, file, source);
          } catch (reason) {
            // A refusal shows under the Upload button; an upload failure already shows on its row with Retry.
            if (reason instanceof AttachRefused) throw new CaptureError(reason.message);
            throw new Reported();
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: SPACING.xs },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACING.xs },
  name: { flexShrink: 1, minWidth: 0 },
});
