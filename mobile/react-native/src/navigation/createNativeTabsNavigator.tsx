import {
  createNavigatorFactory,
  type DefaultNavigatorOptions,
  type NavigatorTypeBagBase,
  type ParamListBase,
  type StaticConfig,
  type TabActionHelpers,
  TabActions,
  type TabNavigationState,
  TabRouter,
  type TabRouterOptions,
  type TypedNavigator,
  useNavigationBuilder,
} from "@react-navigation/native";
import { useEffect, useState } from "react";
import { type ImageSourcePropType, Platform, PlatformColor } from "react-native";
import { Tabs } from "react-native-screens";

import { hasSearchTabs } from "../chrome/platform";
import { useTheme } from "../design/theme";

/** Route adapter onto react-native-screens' native tabs (UITabBarController / Material bottom navigation). */
export type NativeTabsOptions = {
  title?: string;
  /**
   * Icon-only tab item; `title` stays the accessibility name. Android uses Material's `unlabeled` mode. iOS has
   * no hide-label option, so the item has no title (UIKit then draws only the image).
   */
  iconOnly?: boolean;
  /** Template image; tinted by the system. */
  icon?: ImageSourcePropType;
  /** iOS 26.1+: UISearchTab (detached trailing circle). Fixed for the tab's lifetime. */
  role?: "search";
  /** Search-role tab: selecting it focuses the header search bar of the stack inside it. */
  activatesSearch?: boolean;
  /** Action tab: native selection is prevented; a press calls this instead. Stacks stay untouched. */
  action?: () => void;
  accessibilityLabel?: string;
  /** Also the native tab item's accessibility identifier, for UI tests. */
  testID?: string;
};

type Props = DefaultNavigatorOptions<
  ParamListBase,
  string | undefined,
  TabNavigationState<ParamListBase>,
  NativeTabsOptions,
  Record<string, never>,
  unknown
> &
  TabRouterOptions & {
    /** When supplied, the parent owns selection. The router mirrors it for route focus. */
    selectedRoute?: string;
    onSelectRoute?: (name: string) => void;
    /** Hides the native tab bar (a full-screen pushed route such as a conversation). */
    tabBarHidden?: boolean;
  };

function NativeTabsNavigator({
  id, initialRouteName, backBehavior, children, screenOptions, screenListeners, layout, selectedRoute, onSelectRoute, tabBarHidden,
}: Props) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    NativeTabsOptions,
    Record<string, never>
  >(TabRouter, { id, initialRouteName, backBehavior, children, screenOptions, screenListeners, layout });
  const theme = useTheme();
  // Last provenance native acknowledged; JS requests build on it so stale ones are rejected.
  const [provenance, setProvenance] = useState(0);
  const focused = state.routes[state.index]!;
  const selected = state.routes.find((route) => route.name === selectedRoute) ?? focused;

  useEffect(() => {
    if (selected.key !== focused.key) {
      navigation.dispatch({ ...TabActions.jumpTo(selected.name), target: state.key });
    }
  }, [focused.key, navigation, selected, state.key]);

  const androidAppearance = {
    tabBarBackgroundColor: theme.canvas,
    tabBarItemActiveIndicatorColor: theme.soft,
    // Material's 32 dp default leaves only 4 dp above/below a 24 dp icon; 44 dp adds plush vertical breathing room closer to iOS.
    tabBarItemActiveIndicatorHeight: 44,
    tabBarItemActiveIndicatorWidth: 68,
    tabBarItemRippleColor: theme.fill,
    normal: {
      tabBarItemIconColor: theme.muted,
      tabBarItemTitleFontColor: theme.muted,
    },
    selected: {
      tabBarItemIconColor: theme.accentText,
      tabBarItemTitleFontColor: theme.accentText,
    },
    focused: {
      tabBarItemIconColor: theme.accentText,
      tabBarItemTitleFontColor: theme.accentText,
    },
  };

  return (
    <NavigationContent>
      <Tabs.Host
        navStateRequest={{ selectedScreenKey: selected.key, baseProvenance: provenance }}
        rejectStaleNavStateUpdates
        tabBarHidden={tabBarHidden}
        // Android: the container's own colour shows under the gesture bar while the tab bar is hidden (a pushed
        // screen); without it the window's default grey shows there.
        nativeContainerStyle={Platform.OS === "android" ? { backgroundColor: theme.canvas } : undefined}
        colorScheme={Platform.OS === "android" ? (theme.dark ? "dark" : "light") : undefined}
        ios={Platform.OS === "ios" ? { tabBarTintColor: PlatformColor("systemBlue") } : undefined}
        android={selectedRoute !== undefined ? { tabBarRespectsIMEInsets: true } : undefined}
        onTabSelected={({ nativeEvent }) => {
          setProvenance((current) => Math.max(current, nativeEvent.provenance));
          const route = state.routes.find((r) => r.key === nativeEvent.selectedScreenKey);
          if (!route || descriptors[route.key]?.options.action) return;
          if (onSelectRoute) {
            if (nativeEvent.actionOrigin !== "programmatic-js" && route.key !== selected.key) {
              onSelectRoute(route.name);
            }
          } else if (route.key !== focused.key) {
            navigation.dispatch({ ...TabActions.jumpTo(route.name), target: state.key });
          }
        }}
        onTabSelectionRejected={({ nativeEvent }) => setProvenance((current) => Math.max(current, nativeEvent.provenance))}
        onTabSelectionPrevented={({ nativeEvent }) => descriptors[nativeEvent.preventedScreenKey]?.options.action?.()}
      >
        {state.routes.map((route) => {
          const { options, render } = descriptors[route.key]!;
          const icon = options.icon ? { type: "imageSource" as const, imageSource: options.icon } : undefined;
          return (
            <Tabs.Screen
              key={route.key}
              screenKey={route.key}
              title={options.iconOnly && Platform.OS === "ios" ? undefined : (options.title ?? route.name)}
              preventNativeSelection={options.action != null}
              specialEffects={selectedRoute !== undefined ? { repeatedTabSelection: { popToRoot: false } } : undefined}
              tabBarItemAccessibilityLabel={options.accessibilityLabel ?? (options.iconOnly ? options.title : undefined)}
              tabBarItemTestID={options.testID}
              ios={{
                role: hasSearchTabs ? options.role : undefined,
                automaticallyActivatesSearch: options.activatesSearch,
                icon: icon && { ...icon, renderingMode: "template" },
              }}
              android={{
                icon,
                standardAppearance: {
                  ...androidAppearance,
                  ...(options.iconOnly ? { tabBarItemLabelVisibilityMode: "unlabeled" as const } : {}),
                },
              }}
            >
              {render()}
            </Tabs.Screen>
          );
        })}
      </Tabs.Host>
    </NavigationContent>
  );
}

type TypeBag<ParamList extends ParamListBase> = {
  ParamList: ParamList;
  NavigatorID: string | undefined;
  State: TabNavigationState<ParamList>;
  ScreenOptions: NativeTabsOptions;
  EventMap: Record<string, never>;
  NavigationList: Record<keyof ParamList, unknown>;
  Navigator: typeof NativeTabsNavigator;
};

export function createNativeTabsNavigator<
  const ParamList extends ParamListBase,
  const Bag extends NavigatorTypeBagBase = TypeBag<ParamList>,
  const Config extends StaticConfig<Bag> = StaticConfig<Bag>,
>(config?: Config): TypedNavigator<Bag, Config> {
  return createNavigatorFactory(NativeTabsNavigator)(config);
}
