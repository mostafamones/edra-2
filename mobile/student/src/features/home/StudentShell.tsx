import type { ReactNode } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SafeAreaView } from "react-native-screens/experimental";

import { LoadingState, iconSource, useTheme, type IconName } from "../../design/index.ts";
import { pointSized } from "../../navigation/barIcon.ts";
import { createNativeTabsNavigator } from "../../navigation/createNativeTabsNavigator.tsx";
import { SHELL_TABS, shellTabs, type HomeContext, type TabDestinations } from "./seams.ts";

export type ShellTabsParamList = { HomeTab: undefined; LessonsTab: undefined; WorkTab: undefined };
const ROUTES = { home: "HomeTab", lessons: "LessonsTab", work: "WorkTab" } as const satisfies Record<(typeof SHELL_TABS)[number]["key"], keyof ShellTabsParamList>;

const Tabs = createNativeTabsNavigator<ShellTabsParamList>();

const barIcon = (name: IconName) => pointSized(Image.resolveAssetSource(iconSource(name))!);

/**
 * Native tabs for a connected account: Home, then each bound destination (Lessons, Work) in the shared
 * academy context. Lives inside the root stack's `Bootstrap` screen, so focused flows pushed above it
 * (scanner, account creation, later readers, ID, player and assessments) hide the tab bar and return here.
 * Empty Home, failures and blocked accounts never mount the shell. Native chrome isn't part of the
 * entrance stagger: the tab bar is present from the first frame.
 */
export function StudentShell({ home, tabs, context }: { home: ReactNode; tabs: TabDestinations; context: HomeContext | null }) {
  const { colors, scheme } = useTheme();
  return (
    <Tabs.Navigator
      initialRouteName="HomeTab"
      backBehavior="initialRoute"
      palette={{ scheme, tint: colors.primary, background: colors.surface, indicator: colors.primaryTint, foreground: colors.foreground, muted: colors.mutedForeground }}
    >
      {shellTabs(tabs).map((tab) => (
        <Tabs.Screen key={tab.key} name={ROUTES[tab.key]} options={{ title: tab.title, icon: barIcon(tab.icon), testID: `${tab.key}-tab` }}>
          {() => (
            <TabContent>
              {tab.key === "home" ? home : context ? tabs[tab.key]!(context) : <TabLoading />}
            </TabContent>
          )}
        </Tabs.Screen>
      ))}
    </Tabs.Navigator>
  );
}

function TabLoading() {
  const { colors } = useTheme();
  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      <LoadingState />
    </View>
  );
}

/**
 * iOS: a provider per tab reads the tab controller's safe area, so content clears the floating tab bar.
 * Android: the native inset view already lifts the page above the bottom navigation.
 */
function TabContent({ children }: { children: ReactNode }) {
  if (Platform.OS === "ios") return <SafeAreaProvider>{children}</SafeAreaProvider>;
  return (
    <SafeAreaView style={styles.fill} edges={{ bottom: true }}>
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
