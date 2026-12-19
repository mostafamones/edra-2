import { useEffect, useState } from "react";
import { Alert, Image, ScrollView, StyleSheet } from "react-native";

import { AccountScope } from "../core/scope.ts";
import { Hairline, ListRow, SPACING, useTheme } from "../design/index.ts";
import type { CropSource } from "../features/account/AvatarCropModal.tsx";
import { ProfileHost } from "../features/account/ProfileStack.tsx";
import { PreferencesStore, memorySecureItems } from "../features/settings/preferences.ts";
import { SearchHistoryStore } from "../features/settings/searchHistory.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { PreviewAccountService, previewProfileAcademies, previewPushPermission } from "./previewAccount.ts";
import { createPreviewAcademicNotesService } from "./previewAcademicNotes.ts";
import { getSharedPreviewAccount } from "./previewAccountSession.ts";
import { PREVIEW_PROFILE, type PreviewProfileScenario } from "./samples.ts";

const PREVIEW_AVATAR_ART = require("../design/artwork/generated/physics--orbit.png");

function pickPreviewPhoto(): CropSource {
  const resolved = Image.resolveAssetSource(PREVIEW_AVATAR_ART);
  return {
    uri: resolved?.uri ?? "",
    width: resolved?.width || 400,
    height: resolved?.height || 400,
  };
}

export function DevProfileScenarios({ navigation }: RootScreenProps<"DevProfileScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_PROFILE.scenarios) as [PreviewProfileScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <Hairline />
      {entries.map(([scenario, label]) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon="user-circle"
          showChevron
          showDivider
          onPress={() => navigation.navigate("DevProfile", { scenario })}
        />
      ))}
    </ScrollView>
  );
}

export function DevProfile({ navigation, route }: RootScreenProps<"DevProfile">) {
  const { scenario } = route.params;
  const [bundle] = useState(() => {
    const { academies, ids } = previewProfileAcademies(scenario);
    const pushPermission = previewPushPermission(scenario === "profilePushDenied" ? "denied" : "granted");
    if (scenario === "profileConnected") {
      const shared = getSharedPreviewAccount();
      return {
        scope: shared.scope,
        preferences: shared.preferences,
        searchHistory: shared.searchHistory,
        service: shared.service,
        academies,
        ids,
        pushPermission,
        shared: true,
      };
    }
    const storage = memorySecureItems();
    const scope = new AccountScope("00000000-0000-4000-8000-000000007001");
    const preferences = new PreferencesStore(storage);
    const searchHistory = new SearchHistoryStore(storage);
    void preferences.loadFor(scope);
    void searchHistory.loadFor(scope).then(() => searchHistory.recordQuery("Circular motion", true));
    const service = new PreviewAccountService(scenario);
    return { scope, preferences, searchHistory, service, academies, ids, pushPermission, shared: false };
  });

  useEffect(() => {
    if (bundle.shared) return undefined;
    return () => bundle.scope.end();
  }, [bundle]);

  const [academicNotesService] = useState(() =>
    scenario === "profileConnected" ? createPreviewAcademicNotesService() : null,
  );

  return (
    <ProfileHost
      service={bundle.service}
      academies={bundle.academies}
      ids={bundle.ids}
      preferences={bundle.preferences}
      searchHistory={bundle.searchHistory}
      scope={bundle.scope}
      pushPermission={bundle.pushPermission}
      onPickPreviewPhoto={pickPreviewPhoto}
      academicNotesService={academicNotesService}
      onClose={() => navigation.goBack()}
      onOpenStudentId={(academyId) =>
        navigation.navigate("DevStudentId", {
          scenario: "idMany",
          academyId,
        })
      }
      onSignOut={() => {
        Alert.alert("Preview", "Signed out.");
        navigation.goBack();
      }}
      onAccountDeleted={() => {
        Alert.alert("Preview", "Account deleted.");
        navigation.goBack();
      }}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: SPACING.md },
});
