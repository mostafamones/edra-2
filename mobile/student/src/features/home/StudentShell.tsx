import { useRef, useState, type ReactNode } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SafeAreaView } from "react-native-screens/experimental";

import { LoadingState, iconSource, useTheme, type IconName } from "../../design/index.ts";
import { pointSized } from "../../navigation/barIcon.ts";
import { createNativeTabsNavigator } from "../../navigation/createNativeTabsNavigator.tsx";
import { SHELL_TABS, shellTabs, type HomeContext, type TabDestinations } from "./seams.ts";

export type ShellTabsParamList = { HomeTab: undefined; LessonsTab: undefined; WorkTab: undefined; SearchTab: undefined };
const ROUTES = { home: "HomeTab", lessons: "LessonsTab", work: "WorkTab" } as const satisfies Record<(typeof SHELL_TABS)[number]["key"], keyof ShellTabsParamList>;

const Tabs = createNativeTabsNavigator<ShellTabsParamList>();

const barIcon = (name: IconName) => pointSized(Image.resolveAssetSource(iconSource(name))!);

/**
 * Native tabs for a connected account: Home, then each bound destination (Lessons, Work) in the shared
 * academy context, plus the iOS separate search tab beside them (`role: "search"` on iOS 26.1+, native tab
 * fallback on earlier versions). Android puts search in the top app bar instead. Lives inside the root
 * stack's `Bootstrap` screen, so focused flows pushed above it hide the tab bar and return here.
 * Empty Home, failures and blocked accounts never mount the shell.
 */
export function StudentShell({
  home,
  tabs,
  context,
  search,
}: {
  home: ReactNode;
  tabs: TabDestinations;
  context: HomeContext | null;
  /** iOS global search destination (receives `onClose` to return to the previous tab). */
  search?: ((onClose: () => void) => ReactNode) | null;
}) {
  const { colors, scheme } = useTheme();
  const [selectedRoute, setSelectedRoute] = useState<keyof ShellTabsParamList>("HomeTab");
  const previousContentTab = useRef<keyof ShellTabsParamList>("HomeTab");
  const showIosSearchTab = Platform.OS === "ios" && Boolean(search);

  const handleSelectRoute = (name: string) => {
    const route = name as keyof ShellTabsParamList;
    if (route !== "SearchTab") {
      previousContentTab.current = route;
    }
    setSelectedRoute(route);
  };

  const closeSearch = () => {
    setSelectedRoute(previousContentTab.current);
  };

  return (
    <Tabs.Navigator
      initialRouteName="HomeTab"
      selectedRoute={selectedRoute}
      onSelectRoute={handleSelectRoute}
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
      {showIosSearchTab ? (
        <Tabs.Screen
          name="SearchTab"
          options={{
            title: "Search",
            icon: barIcon("search-01"),
            role: "search",
            activatesSearch: true,
            accessibilityLabel: "Search",
            testID: "search-tab",
          }}
        >
          {() => <TabContent>{context && search ? search(closeSearch) : <TabLoading />}</TabContent>}
        </Tabs.Screen>
      ) : null}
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
