import type { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Platform } from "react-native";

import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import type { RootStackParamList } from "../navigation/routes.ts";
import { ComponentGallery } from "./ComponentGallery.tsx";
import { DevHub } from "./DevHub.tsx";
import { DevInvitation } from "./DevInvitation.tsx";
import { DevCamera, DevJoin, DevJoinScenarios } from "./DevJoin.tsx";
import { DevRouteProbe } from "./DevRouteProbe.tsx";
import { DevCreateAccount, DevRecoverPassword } from "./DevRegistration.tsx";
import { DevSetup, DevSetupScenarios } from "./DevSetup.tsx";
import { DevSignIn } from "./DevSignIn.tsx";
import { DevStudentId, DevStudentIdScenarios } from "./DevStudentId.tsx";
import { DevLessons, DevLessonsScenarios } from "./DevLessons.tsx";
import { DevPlayer, DevPlayerScenarios } from "./DevPlayer.tsx";
import { DevLessonAccess, DevLessonAccessScenarios } from "./DevLessonAccess.tsx";
import { DevProfile, DevProfileScenarios } from "./DevProfile.tsx";
import { DevNotifications, DevNotificationsScenarios } from "./DevNotifications.tsx";
import { DevSearch, DevSearchScenarios } from "./DevSearch.tsx";

type RootStack = ReturnType<typeof createNativeStackNavigator<RootStackParamList>>;

/**
 * The development-only stack group. Loaded only through a `__DEV__`-guarded `require` in the root
 * navigator, so production bundles contain none of these screens or the synthetic sample links.
 */
export function developmentScreens(Stack: RootStack) {
  return (
    <Stack.Group>
      <Stack.Screen name="DevHub" component={DevHub} options={{ title: "Developer" }} />
      <Stack.Screen name="DevGallery" options={{ title: "Components" }}>
        {({ navigation }: RootScreenProps<"DevGallery">) => (
          <ComponentGallery onPreviewBootstrap={() => navigation.navigate("Bootstrap")} />
        )}
      </Stack.Screen>
      <Stack.Screen
        name="DevRouteProbe"
        component={DevRouteProbe}
        options={({ route }) => ({ title: `Route ${route.params.depth}` })}
      />
      <Stack.Screen name="DevInvitation" component={DevInvitation} options={{ title: "Invitation" }} />
      <Stack.Screen name="DevSignIn" component={DevSignIn} options={{ title: "Sign-in preview" }} />
      <Stack.Screen name="DevCreateAccount" component={DevCreateAccount} options={{ title: "Create account preview" }} />
      <Stack.Screen name="DevRecoverPassword" component={DevRecoverPassword} options={{ title: "Recovery preview" }} />
      <Stack.Screen name="DevSetupScenarios" component={DevSetupScenarios} options={{ title: "Setup preview" }} />
      <Stack.Screen name="DevSetup" component={DevSetup} options={{ title: "Setup" }} />
      <Stack.Screen name="DevCamera" component={DevCamera} options={{ headerShown: false }} />
      <Stack.Screen name="DevJoinScenarios" component={DevJoinScenarios} options={{ title: "Joining preview" }} />
      <Stack.Screen name="DevJoin" component={DevJoin} options={{ title: "Joining" }} />
      <Stack.Screen name="DevStudentIdScenarios" component={DevStudentIdScenarios} options={{ title: "Student ID preview" }} />
      <Stack.Screen name="DevStudentId" component={DevStudentId} options={{ headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="DevLessonsScenarios" component={DevLessonsScenarios} options={{ title: "Lessons preview" }} />
      <Stack.Screen name="DevLessons" component={DevLessons} options={{ headerShown: false }} />
      <Stack.Screen name="DevPlayerScenarios" component={DevPlayerScenarios} options={{ title: "Player preview" }} />
      <Stack.Screen name="DevPlayer" component={DevPlayer} options={{ headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="DevLessonAccessScenarios" component={DevLessonAccessScenarios} options={{ title: "Lesson access preview" }} />
      <Stack.Screen name="DevLessonAccess" component={DevLessonAccess} options={{ title: "Lesson", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="DevProfileScenarios" component={DevProfileScenarios} options={{ title: "Profile preview" }} />
      <Stack.Screen name="DevProfile" component={DevProfile} options={{ headerShown: false }} />
      <Stack.Screen name="DevNotificationsScenarios" component={DevNotificationsScenarios} options={{ title: "Notifications preview" }} />
      <Stack.Screen name="DevNotifications" component={DevNotifications} options={{ headerShown: false }} />
      <Stack.Screen name="DevSearchScenarios" component={DevSearchScenarios} options={{ title: "Search preview" }} />
      <Stack.Screen
        name="DevSearch"
        component={DevSearch}
        options={{
          headerShown: Platform.OS === "ios",
          title: "Search",
          ...(Platform.OS === "ios" ? { headerLargeTitleEnabled: true, headerBackButtonDisplayMode: "minimal" } : undefined),
        }}
      />
    </Stack.Group>
  );
}
