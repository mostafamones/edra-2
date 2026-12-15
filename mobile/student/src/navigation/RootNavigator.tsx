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
import { BootstrapScreen } from "../screens/BootstrapScreen.tsx";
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
        {development?.developmentScreens(Stack)}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
