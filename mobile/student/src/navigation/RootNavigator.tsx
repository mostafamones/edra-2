import { useEffect, useMemo, useRef } from "react";
import { StatusBar } from "expo-status-bar";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
} from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackScreenProps } from "@react-navigation/native-stack";

import { useTheme } from "../design/index.ts";
import { ComponentGallery } from "../dev/ComponentGallery.tsx";
import { DevHub } from "../dev/DevHub.tsx";
import { DevInvitation } from "../dev/DevInvitation.tsx";
import { DevRouteProbe } from "../dev/DevRouteProbe.tsx";
import { BootstrapScreen } from "../screens/BootstrapScreen.tsx";
import { useModel, useServices } from "../services.tsx";
import { initialRoute, routeForIntake, type NavigationTarget, type RootStackParamList } from "./routes.ts";
import { navigationTheme } from "./theme.ts";

const Stack = createNativeStackNavigator<RootStackParamList>();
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
  const { links } = useServices();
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
    const target = routeForIntake(lastEvent, __DEV__);
    if (target) navigate(target);
  };
  useEffect(routePending, [lastEvent]);

  return (
    <NavigationContainer ref={navigationRef} theme={theme} onReady={routePending}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack.Navigator initialRouteName={initialRoute(__DEV__)} screenOptions={{ headerShadowVisible: false }}>
        <Stack.Screen name="Bootstrap" options={{ headerShown: false }}>
          {({ navigation }: RootScreenProps<"Bootstrap">) => (
            <BootstrapScreen onOpenDeveloperHub={__DEV__ ? () => navigation.popTo("DevHub") : undefined} />
          )}
        </Stack.Screen>
        {__DEV__ ? (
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
          </Stack.Group>
        ) : null}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
