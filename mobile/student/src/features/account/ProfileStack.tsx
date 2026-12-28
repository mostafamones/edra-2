import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";

import type { AcademiesService } from "../../api/academies.ts";
import type { AcademicNotesService } from "../../api/academicNotes.ts";
import type { AccountService } from "../../api/account.ts";
import type { StudentHomeService } from "../../api/studentHome.ts";
import type { StudentIdsService } from "../../api/studentIds.ts";
import type { AccountScope } from "../../core/scope.ts";
import { useModel } from "../../services.tsx";
import { AcademicNotesScreen } from "../notes/AcademicNotesScreen.tsx";
import type { PreferencesStore } from "../settings/preferences.ts";
import { nativePushPermission, usePushPermission, type PushPermissionAdapter } from "../settings/pushPermission.ts";
import { PushSettingsScreen } from "../settings/PushSettingsScreen.tsx";
import type { SearchHistoryStore } from "../settings/searchHistory.ts";
import { SettingsScreen } from "../settings/SettingsScreen.tsx";
import type { CropSource } from "./AvatarCropModal.tsx";
import { EditProfileScreen } from "./EditProfileScreen.tsx";
import { PhoneNumbersScreen } from "./PhoneNumbersScreen.tsx";
import { ProfileScreen, type AcademicNotesSeam } from "./ProfileScreen.tsx";
import { ProfileModel } from "./profileModel.ts";
import { SecurityScreen } from "./SecurityScreen.tsx";

export type ProfileStackParamList = {
  ProfileHome: undefined;
  AcademicNotes: undefined;
  EditProfile: undefined;
  PhoneNumbers: undefined;
  Security: undefined;
  Settings: undefined;
  PushSettings: undefined;
};

const Stack = createNativeStackNavigator<ProfileStackParamList>();

export type ProfileHostProps = {
  service: AccountService;
  academies: AcademiesService | null;
  ids: StudentIdsService | null;
  home?: StudentHomeService | null;
  preferences: PreferencesStore;
  searchHistory: SearchHistoryStore;
  scope: AccountScope;
  pushPermission?: PushPermissionAdapter;
  academicNotes?: AcademicNotesSeam | null;
  academicNotesService?: AcademicNotesService | null;
  hour12?: boolean;
  onClose: () => void;
  onOpenStudentId?: (academyId: string | null) => void;
  onSignOut: () => void;
  onAccountDeleted: () => Promise<void> | void;
  onProfileChanged?: () => void;
  onPickPreviewPhoto?: () => CropSource;
};

/**
 * Focused native stack for Profile, Edit profile, Phone numbers, Security and Settings.
 * Mounted above the tab shell and bound to one `AccountScope`.
 */
export function ProfileHost({
  service,
  academies,
  ids,
  home = null,
  preferences,
  searchHistory,
  scope,
  pushPermission,
  academicNotes = null,
  academicNotesService = null,
  hour12 = true,
  onClose,
  onOpenStudentId,
  onSignOut,
  onAccountDeleted,
  onProfileChanged,
  onPickPreviewPhoto,
}: ProfileHostProps) {
  const [adapter] = useState<PushPermissionAdapter>(() => pushPermission ?? nativePushPermission());
  const push = usePushPermission(adapter);
  const [model] = useState(
    () =>
      new ProfileModel({
        service,
        academies,
        ids,
        home,
        preferences,
        scope,
        onChanged: onProfileChanged,
      }),
  );

  const [notesUnread, setNotesUnread] = useState(0);
  const profileState = useModel(model);

  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);

  useEffect(() => {
    if (!academicNotesService || !scope.isActive) return;
    const controller = new AbortController();
    void academicNotesService
      .list({ scope, academyId: null, limit: 1, signal: controller.signal })
      .then((res) => {
        if (res.ok && scope.isActive) setNotesUnread(res.value.unread);
      });
    return () => controller.abort();
  }, [academicNotesService, scope]);

  return (
    <Stack.Navigator screenOptions={{ headerShown: false, animation: "default" }}>
      <Stack.Screen name="ProfileHome">
        {({ navigation }) => {
          const boundAcademicNotes: AcademicNotesSeam | null =
            academicNotes
            ?? (academicNotesService
              ? {
                  unreadCount: notesUnread,
                  onOpen: () => navigation.navigate("AcademicNotes"),
                }
              : null);
          return (
            <ProfileScreen
              model={model}
              academicNotes={boundAcademicNotes}
              onBack={onClose}
              onEditProfile={() => navigation.navigate("EditProfile")}
              onOpenStudentId={onOpenStudentId}
              onOpenPhoneNumbers={() => navigation.navigate("PhoneNumbers")}
              onOpenSettings={() => navigation.navigate("Settings")}
              onOpenSecurity={() => navigation.navigate("Security")}
              onSignOut={onSignOut}
            />
          );
        }}
      </Stack.Screen>
      {academicNotesService ? (
        <Stack.Screen name="AcademicNotes">
          {({ navigation }) => (
            <AcademicNotesScreen
              service={academicNotesService}
              scope={scope}
              academies={profileState.academies.map((a) => ({ id: a.id, name: a.name }))}
              hour12={hour12}
              onUnreadChanged={(unread) => {
                setNotesUnread(unread);
                onProfileChanged?.();
              }}
              onContextLost={() => model.refresh()}
              onBack={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
      ) : null}
      <Stack.Screen name="EditProfile">
        {({ navigation }) => (
          <EditProfileScreen
            model={model}
            service={service}
            scope={scope}
            onBack={() => navigation.goBack()}
            onPickPreviewPhoto={onPickPreviewPhoto}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="PhoneNumbers">
        {({ navigation }) => (
          <PhoneNumbersScreen
            model={model}
            service={service}
            scope={scope}
            onBack={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Security">
        {({ navigation }) => (
          <SecurityScreen
            service={service}
            scope={scope}
            onBack={() => navigation.goBack()}
            onAccountDeleted={onAccountDeleted}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Settings">
        {({ navigation }) => (
          <SettingsScreen
            service={service}
            scope={scope}
            preferences={preferences}
            searchHistory={searchHistory}
            pushStatus={push.status}
            onBack={() => navigation.goBack()}
            onOpenPushSettings={() => navigation.navigate("PushSettings")}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="PushSettings">
        {({ navigation }) => (
          <PushSettingsScreen
            service={service}
            scope={scope}
            preferences={preferences}
            pushStatus={push.status}
            onRequestPermission={() => void push.request()}
            onOpenSettings={push.openSettings}
            onBack={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
    </Stack.Navigator>
  );
}
