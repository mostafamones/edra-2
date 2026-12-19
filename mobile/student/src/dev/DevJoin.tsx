import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";

import type { SecureItems } from "../auth/secureStorage.ts";
import { AccountScope } from "../core/scope.ts";
import { Hairline, ListRow, SPACING, useTheme } from "../design/index.ts";
import { ScanInvitationScreen } from "../features/joining/ScanInvitationScreen.tsx";
import { JoiningRoot } from "../features/joining/JoiningRoot.tsx";
import { SignedOutInvitation } from "../features/joining/JoiningScreens.tsx";
import { InvitationPreviewModel } from "../features/joining/invitationPreviewModel.ts";
import { LinkIntake } from "../links/intake.ts";
import { PendingInvitationStore } from "../links/pendingInvitation.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { useModel } from "../services.tsx";
import { STUDENT_SCHEME } from "../appIdentity.ts";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { previewHomeSeams } from "./previewHome.tsx";
import { PreviewJoinService } from "./previewJoin.ts";
import { PREVIEW_JOIN, SAMPLE_STUDENT_TOKEN, type PreviewJoinScenario } from "./samples.ts";

export const SAMPLE_INVITE = `${STUDENT_SCHEME}://invite/student/${SAMPLE_STUDENT_TOKEN}`;

/** Development-only list of joining scenarios. */
export function DevJoinScenarios({ navigation }: RootScreenProps<"DevJoinScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_JOIN.scenarios) as [PreviewJoinScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <Hairline />
      <ListRow title="Camera preview" leadingIcon="qr-code" showChevron onPress={() => navigation.navigate("DevCamera")} />
      {entries.map(([scenario, label], index) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon={
            scenario.startsWith("signedOut")
              ? "lock-password"
              : scenario === "options"
                ? "link-01"
                : scenario.startsWith("landing")
                  ? "school-01"
                  : scenario.startsWith("enroll")
                    ? "calendar-03"
                    : "qr-code"
          }
          showChevron
          showDivider={index < entries.length - 1}
          onPress={() => navigation.navigate("DevJoin", { scenario })}
        />
      ))}
    </ScrollView>
  );
}

/** In-memory secure items for preview intakes, so previews never touch the real pending invitation. */
export function memoryItems(): SecureItems {
  const map = new Map<string, string>();
  return {
    getItemAsync: async (key) => map.get(key) ?? null,
    setItemAsync: async (key, value) => void map.set(key, value),
    deleteItemAsync: async (key) => void map.delete(key),
  };
}

/** Exercise native permissions and decoding without writing to the student's pending invitations. */
export function DevCamera({ navigation }: RootScreenProps<"DevCamera">) {
  const [links] = useState(() => new LinkIntake(new PendingInvitationStore(memoryItems()), {
    scheme: STUDENT_SCHEME,
    trustedHosts: ["learn.edra.invalid"],
  }));
  return (
    <ScanInvitationScreen
      accept={(text) => links.accept(text)}
      onDone={() => {
        if (links.pending) navigation.replace("DevJoin", { scenario: "existing" });
        else navigation.goBack();
      }}
    />
  );
}

/**
 * The production joining, enrollment, welcome and Home screens over deterministic preview services, a
 * preview account scope and a separate in-memory intake. Nothing reaches a backend, the session or the real
 * pending invitation; the scanner is simulated by receiving the synthetic invite, and the booking form is
 * never opened. A completed join connects the preview academy for Home, whose content comes from the
 * preview student Home feed. The shell-seams scenario also binds development placeholders for every
 * navigation seam.
 */
export function DevJoin({ navigation, route }: RootScreenProps<"DevJoin">) {
  const { scenario } = route.params;
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  const [preview] = useState(() => {
    const links = new LinkIntake(new PendingInvitationStore(memoryItems()), { scheme: STUDENT_SCHEME, trustedHosts: ["learn.edra.invalid"] });
    const service = new PreviewJoinService(scenario);
    return { links, service, scope: new AccountScope("preview-student"), home: previewHomeSeams(scenario, service.academies, (academyId) => navigation.navigate("DevStudentId", { scenario: "idMany", academyId })) };
  });
  // Join options and Home start without an invitation; every other scenario receives the sample invite.
  const withoutInvite = scenario === "options" || scenario.startsWith("landing");
  const [ready, setReady] = useState(withoutInvite);
  useEffect(() => {
    if (!withoutInvite) void preview.links.accept(SAMPLE_INVITE).then(() => setReady(true));
  }, [preview, withoutInvite]);
  const leave = () => {
    preview.scope.end();
    navigation.goBack();
  };
  const footer = <AppearanceToggle />;
  if (!ready) return null;

  if (scenario === "signedOut" || scenario === "signedOutInvalid") {
    return <SignedOutPreview onScan={() => navigation.navigate("DevCamera")} links={preview.links} service={preview.service} onLeave={leave} footer={footer} />;
  }
  return (
    <JoiningRoot
      next={scenario.startsWith("landing") ? "done" : "join"}
      scope={preview.scope}
      invitations={preview.service.services}
      academies={preview.service.academies}
      links={preview.links}
      home={preview.home}
      reduceMotion={scenario === "welcomeReduced" ? true : undefined}
      openScanner={() => void preview.links.accept(SAMPLE_INVITE)}
      openUrl={() => {}}
      onSignOut={leave}
      onSetupRequired={leave}
      footer={footer}
    />
  );
}

function SignedOutPreview({ links, service, onLeave, footer, onScan }: { onScan: () => void; links: LinkIntake; service: PreviewJoinService; onLeave: () => void; footer: ReactNode }) {
  const { pending } = useModel(links);
  const [model] = useState(() => (pending ? new InvitationPreviewModel(pending, service.preview) : null));
  useEffect(() => {
    void model?.start();
    return () => model?.dispose();
  }, [model]);
  if (!model) return null;
  return <SignedOutInvitation onScan={onScan} model={model} onSignIn={onLeave} onCreateAccount={onLeave} onCancel={onLeave} footer={footer} />;
}

const styles = StyleSheet.create({
  content: { paddingTop: SPACING.md, paddingBottom: SPACING.xxl },
});
