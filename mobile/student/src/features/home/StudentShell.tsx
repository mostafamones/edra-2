import { createContext, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-screens/experimental";

import { LoadingState, tabBarIconSource, useTheme, type IconName } from "../../design/index.ts";
import { pointSized } from "../../navigation/barIcon.ts";
import { createNativeTabsNavigator } from "../../navigation/createNativeTabsNavigator.tsx";
import { SHELL_TABS, shellTabs, type HomeContext, type TabDestinations } from "./seams.ts";

export type ShellTabsParamList = { HomeTab: undefined; LessonsTab: undefined; WorkTab: undefined; SearchTab: undefined };
const ROUTES = { home: "HomeTab", lessons: "LessonsTab", work: "WorkTab" } as const satisfies Record<(typeof SHELL_TABS)[number]["key"], keyof ShellTabsParamList>;

const Tabs = createNativeTabsNavigator<ShellTabsParamList>();

const barIcon = (name: IconName) => pointSized(Image.resolveAssetSource(tabBarIconSource(name))!);

/**
 * Native tabs for a connected account: Home, then each bound destination (Lessons, Work) in the shared
 * academy context, plus the iOS separate search tab beside them (`role: "search"` on iOS 26.1+, native tab
 * fallback on earlier versions). Android puts search in the top app bar instead. Lives inside the root
 * stack's `Bootstrap` screen, so focused flows pushed above it hide the tab bar and return here.
 * Empty Home, failures and blocked accounts never mount the shell.
 */
export type ShellPendingLesson = Readonly<{ key: number; target: { academyId: string; lessonId: string; title: string } }>;

export type ShellTabContextValue = Readonly<{
  openLessonInLessonsTab: (target: { academyId: string; lessonId: string; title: string }) => void;
  pendingLesson: ShellPendingLesson | null;
  clearPendingLesson: (key: number) => void;
}>;

export const ShellTabContext = createContext<ShellTabContextValue | null>(null);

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
  const [openedTabs, setOpenedTabs] = useState<ReadonlySet<keyof ShellTabsParamList>>(() => new Set(["HomeTab"]));
  const previousContentTab = useRef<keyof ShellTabsParamList>("HomeTab");
  const nextLessonKey = useRef(0);
  const [pendingLesson, setPendingLesson] = useState<ShellPendingLesson | null>(null);
  const showIosSearchTab = Platform.OS === "ios" && Boolean(search);

  const markOpened = useCallback((route: keyof ShellTabsParamList) => {
    setOpenedTabs((current) => (current.has(route) ? current : new Set([...current, route])));
  }, []);

  const handleSelectRoute = (name: string) => {
    const route = name as keyof ShellTabsParamList;
    if (route !== "SearchTab") {
      previousContentTab.current = route;
    }
    markOpened(route);
    setSelectedRoute(route);
  };

  const openLessonInLessonsTab = useCallback(
    (target: { academyId: string; lessonId: string; title: string }) => {
      if (!tabs.lessons) return;
      nextLessonKey.current += 1;
      setPendingLesson({ key: nextLessonKey.current, target });
      previousContentTab.current = "LessonsTab";
      markOpened("LessonsTab");
      setSelectedRoute("LessonsTab");
    },
    [tabs.lessons, markOpened],
  );

  const clearPendingLesson = useCallback((key: number) => {
    setPendingLesson((current) => (current?.key === key ? null : current));
  }, []);

  const shellTabValue = useMemo(
    () => ({ openLessonInLessonsTab, pendingLesson, clearPendingLesson }),
    [openLessonInLessonsTab, pendingLesson, clearPendingLesson],
  );

  const closeSearch = () => {
    setSelectedRoute(previousContentTab.current);
  };

  return (
    <ShellTabContext.Provider value={shellTabValue}>
    <Tabs.Navigator
      initialRouteName="HomeTab"
      selectedRoute={selectedRoute}
      onSelectRoute={handleSelectRoute}
      backBehavior="initialRoute"
      palette={{ scheme, tint: colors.primary, background: colors.surface, indicator: colors.primaryTint, foreground: colors.foreground, muted: colors.mutedForeground }}
    >
      {shellTabs(tabs).map((tab) => {
        const routeName = ROUTES[tab.key];
        const opened = tab.key === "home" || openedTabs.has(routeName);
        return (
          <Tabs.Screen key={tab.key} name={routeName} options={{ title: tab.title, icon: barIcon(tab.icon), testID: `${tab.key}-tab` }}>
            {() => (
              <TabContent>
                {tab.key === "home" ? home : context && opened ? tabs[tab.key]!(context) : <TabLoading />}
              </TabContent>
            )}
          </Tabs.Screen>
        );
      })}
      {showIosSearchTab ? (
        <Tabs.Screen
          name="SearchTab"
          options={{
            title: "Search",
            sfSymbol: "magnifyingglass",
            role: "search",
            activatesSearch: true,
            accessibilityLabel: "Search",
            testID: "search-tab",
          }}
        >
          {() => <TabContent>{context && search && openedTabs.has("SearchTab") ? search(closeSearch) : <TabLoading />}</TabContent>}
        </Tabs.Screen>
      ) : null}
    </Tabs.Navigator>
    </ShellTabContext.Provider>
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
 * iOS: render directly under the root SafeAreaProvider so `insets.top` reflects the true status-bar
 * height (a nested SafeAreaProvider inside UITabBarController inflates the top inset on iOS 26).
 * Android: the native inset view lifts the page above the bottom navigation.
 */
function TabContent({ children }: { children: ReactNode }) {
  if (Platform.OS === "ios") return <>{children}</>;
  return (
    <SafeAreaView style={styles.fill} edges={{ bottom: true }}>
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
