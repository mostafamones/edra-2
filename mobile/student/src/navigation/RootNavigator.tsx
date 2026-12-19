import { useEffect, useMemo, useRef } from "react";
import { StatusBar } from "expo-status-bar";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
} from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackScreenProps } from "@react-navigation/native-stack";
import { Linking } from "react-native";

import { useTheme } from "../design/index.ts";
import { ScanInvitationScreen } from "../features/joining/ScanInvitationScreen.tsx";
import { CreateAccountHost, RecoveryHost } from "../features/registration/FlowHosts.tsx";
import { StudentIdRoute } from "../features/id/StudentIdRoute.tsx";
import { ProfileRoute } from "../features/account/ProfileRoute.tsx";
import { ID_MESSAGES } from "../features/id/messages.ts";
import { RootScreen } from "../screens/RootScreen.tsx";
import { useModel, useServices } from "../services.tsx";
import { initialRoute, routeForIntake, type NavigationTarget, type RootStackParamList } from "./routes.ts";
import { navigationTheme } from "./theme.ts";

const Stack = createNativeStackNavigator<RootStackParamList>();

// Development screens load only when `__DEV__`: Metro inlines it as `false` in production, folds the
// condition and drops the `require`, so no developer route, screen or sample link reaches a release bundle.
const development: typeof import("../dev/developmentScreens.tsx") | null = __DEV__
  ? require("../dev/developmentScreens.tsx")
  : null;
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export type RootScreenProps<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;

function navigate(target: NavigationTarget) {
  // The union is checked by `routes.ts`; React Navigation's overloads can't narrow a union argument.
  (navigationRef.navigate as (name: string, params?: object) => void)(target.name, target.params);
}

/**
 * Root native stack (UINavigationController / Android fragments via react-native-screens). Routing from
 * deep links uses the intake's typed events, never the raw URL, so tokens stay out of navigation state.
 * No `linking` config is passed to the container for the same reason.
 */
export function RootNavigator() {
  const { colors, scheme } = useTheme();
  const { links, registration, session, authHandoff } = useServices();
  const { lastEvent } = useModel(links);
  const theme = useMemo(
    () => navigationTheme(colors, (scheme === "dark" ? DarkTheme : DefaultTheme).fonts),
    [colors, scheme],
  );

  // Route each intake event once, after the container is ready.
  const handled = useRef(0);
  const routePending = () => {
    if (!lastEvent || lastEvent.sequence <= handled.current || !navigationRef.isReady()) return;
    handled.current = lastEvent.sequence;
    const target = routeForIntake(lastEvent, __DEV__, navigationRef.getCurrentRoute()?.name as keyof RootStackParamList | undefined);
    if (target) navigate(target);
  };
  useEffect(routePending, [lastEvent]);

  return (
    <NavigationContainer ref={navigationRef} theme={theme} onReady={routePending}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack.Navigator initialRouteName={initialRoute(__DEV__)} screenOptions={{ headerShadowVisible: false }}>
        <Stack.Screen name="Bootstrap" options={{ headerShown: false }}>
          {({ navigation }: RootScreenProps<"Bootstrap">) => (
            <RootScreen
              onOpenDeveloperHub={__DEV__ ? () => navigation.popTo("DevHub") : undefined}
              onScanInvitation={() => navigation.navigate("ScanInvitation")}
              onOpenStudentId={(academyId) => navigation.navigate("StudentId", { academyId })}
              onOpenProfile={() => navigation.navigate("Profile")}
              flows={
                registration
                  ? {
                      onCreateAccount: () => navigation.navigate("CreateAccount"),
                      onForgotPassword: () => navigation.navigate("RecoverPassword"),
                    }
                  : undefined
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="CreateAccount" options={{ headerShown: false }}>
          {({ navigation }: RootScreenProps<"CreateAccount">) =>
            registration ? (
              <CreateAccountHost
                deps={{
                  service: registration,
                  signIn: (phone, password) => session.signIn(phone, password),
                  openLink: (url) => Linking.openURL(url),
                }}
                handoff={authHandoff}
                navigation={navigation}
                onExit={(signedIn) => (signedIn ? navigation.popTo("Bootstrap") : navigation.goBack())}
              />
            ) : (
              <Unavailable onReady={() => navigation.goBack()} />
            )
          }
        </Stack.Screen>
        <Stack.Screen name="RecoverPassword" options={{ headerShown: false }}>
          {({ navigation }: RootScreenProps<"RecoverPassword">) =>
            registration ? (
              <RecoveryHost
                deps={{
                  service: registration,
                  // The server revoked every session of the account; clear any local one too. The pending
                  // invitation is device intent and stays.
                  onPasswordChanged: () => (session.state === "authenticated" ? session.signOut() : undefined),
                }}
                handoff={authHandoff}
                navigation={navigation}
                onExit={() => navigation.goBack()}
              />
            ) : (
              <Unavailable onReady={() => navigation.goBack()} />
            )
          }
        </Stack.Screen>
        <Stack.Screen name="ScanInvitation" options={{ headerShown: false, presentation: "fullScreenModal", animation: "slide_from_bottom" }}>
          {({ navigation }: RootScreenProps<"ScanInvitation">) => (
            <ScanInvitationScreen accept={(text) => links.accept(text)} onDone={() => navigation.goBack()} />
          )}
        </Stack.Screen>
        <Stack.Screen name="StudentId" options={{ title: ID_MESSAGES.title, headerBackButtonDisplayMode: "minimal" }}>
          {({ navigation, route }: RootScreenProps<"StudentId">) => (
            <StudentIdRoute academyId={route.params.academyId} onClose={() => navigation.goBack()} />
          )}
        </Stack.Screen>
        <Stack.Screen name="Profile" options={{ headerShown: false }}>
          {({ navigation }: RootScreenProps<"Profile">) => (
            <ProfileRoute
              onClose={() => navigation.goBack()}
              onOpenStudentId={(academyId) => navigation.navigate("StudentId", { academyId })}
            />
          )}
        </Stack.Screen>
        {development?.developmentScreens(Stack)}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** A flow route reached without a bound service (it is never linked then): return at once. */
function Unavailable({ onReady }: { onReady: () => void }) {
  useEffect(onReady, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
