import { ScrollView, StyleSheet, View } from "react-native";

import { Button, EmptyState, InlineFeedback, LAYOUT, ListRow, SPACING, useTheme } from "../design/index.ts";
import { redactToken } from "../links/deepLinks.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { useModel, useServices } from "../services.tsx";

/** Development inspector for the pending invitation and the latest intake outcome. Never shows a full token. */
export function DevInvitation(_: RootScreenProps<"DevInvitation">) {
  const { colors } = useTheme();
  const { links } = useServices();
  const { pending, lastEvent } = useModel(links);

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      {lastEvent?.type === "invalidInvitation" ? (
        <InlineFeedback tone="danger" title="This invitation link isn't valid." style={styles.inset} />
      ) : lastEvent?.type === "storageFailed" ? (
        <InlineFeedback tone="danger" title="Couldn't keep this invitation." style={styles.inset} />
      ) : null}
      {pending ? (
        <View>
          <ListRow title="Type" trailingTitle={pending.kind === "student" ? "Student invite" : "Booking link"} showDivider />
          <ListRow title="Token" trailingTitle={redactToken(pending.token)} showDivider />
          <ListRow title="Received" trailingTitle={new Date(pending.receivedAt).toLocaleString()} showDivider />
          <View style={styles.inset}>
            <Button label="Clear invitation" variant="destructive" onPress={() => void links.clearPending()} />
          </View>
        </View>
      ) : (
        <EmptyState icon="qr-code" title="No pending invitation" />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: SPACING.lg, gap: SPACING.lg },
  inset: { marginHorizontal: LAYOUT.screenInset },
});
