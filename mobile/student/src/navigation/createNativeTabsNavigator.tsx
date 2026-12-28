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
import { type ColorValue, type ImageSourcePropType, Platform } from "react-native";
import { Tabs } from "react-native-screens";

const [iosMajor = 0, iosMinor = 0] = Platform.OS === "ios" ? String(Platform.Version).split(".").map(Number) : [];

/**
 * UISearchTab through the UITab API (react-native-screens: iOS 26.1+). Gates the detached circular
 * search button beside the floating tab bar; earlier iOS versions fall back to a standard native tab.
 */
export const hasSearchTabs = Platform.OS === "ios" && (iosMajor > 26 || (iosMajor === 26 && iosMinor >= 1));

/**
 * Route adapter onto react-native-screens' native tabs: UITabBarController on iOS (the floating Liquid Glass
 * tab bar with detached search button on iOS 26.1+, classic bar fallback on earlier versions) and Material
 * bottom navigation on Android.
 */
export type NativeTabsOptions = {
  title?: string;
  /** Template image; tinted by the system. */
  icon?: ImageSourcePropType;
  /** Optional iOS SF Symbol name (used instead of `icon` on iOS when provided). */
  sfSymbol?: string;
  /** iOS 26.1+: UISearchTab (detached trailing circle beside tabs). Fixed for the tab's lifetime. */
  role?: "search";
  /** Search-role tab: selecting it activates search when a native header search bar is attached. */
  activatesSearch?: boolean;
  accessibilityLabel?: string;
  /** Also the native tab item's accessibility identifier, for UI tests. */
  testID?: string;
};

export type TabsPalette = Readonly<{
  scheme: "light" | "dark";
  tint: ColorValue;
  background: ColorValue;
  indicator: ColorValue;
  foreground: ColorValue;
  muted: ColorValue;
}>;

type Props = DefaultNavigatorOptions<
  ParamListBase,
  string | undefined,
  TabNavigationState<ParamListBase>,
  NativeTabsOptions,
  Record<string, never>,
  unknown
> &
  TabRouterOptions & {
    /** Semantic colors for the bars: iOS tints the selected item; Android also paints the bar. */
    palette?: TabsPalette;
    /** Optional controlled route selection (used to return to the previous tab when closing iOS Search). */
    selectedRoute?: string;
    onSelectRoute?: (name: string) => void;
  };

function NativeTabsNavigator({ id, initialRouteName, backBehavior, children, screenOptions, screenListeners, layout, palette, selectedRoute, onSelectRoute }: Props) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    NativeTabsOptions,
    Record<string, never>
  >(TabRouter, { id, initialRouteName, backBehavior, children, screenOptions, screenListeners, layout });
  // Last provenance native acknowledged; JS requests build on it so stale ones are rejected.
  const [provenance, setProvenance] = useState(0);
  const focused = state.routes[state.index]!;
  const selected = state.routes.find((route) => route.name === selectedRoute) ?? focused;

  useEffect(() => {
    if (selected.key !== focused.key) {
      navigation.dispatch({ ...TabActions.jumpTo(selected.name), target: state.key });
    }
  }, [focused.key, navigation, selected, state.key]);

  return (
    <NavigationContent>
      <Tabs.Host
        colorScheme={palette?.scheme}
        navStateRequest={{ selectedScreenKey: selected.key, baseProvenance: provenance }}
        rejectStaleNavStateUpdates
        ios={Platform.OS === "ios" && palette ? { tabBarTintColor: palette.tint } : undefined}
        onTabSelected={({ nativeEvent }) => {
          setProvenance((current) => Math.max(current, nativeEvent.provenance));
          const route = state.routes.find((r) => r.key === nativeEvent.selectedScreenKey);
          if (!route) return;
          if (onSelectRoute) {
            if (nativeEvent.actionOrigin !== "programmatic-js" && route.key !== selected.key) {
              onSelectRoute(route.name);
            }
          } else if (route.key !== focused.key) {
            navigation.dispatch({ ...TabActions.jumpTo(route.name), target: state.key });
          }
        }}
        onTabSelectionRejected={({ nativeEvent }) => setProvenance((current) => Math.max(current, nativeEvent.provenance))}
      >
        {state.routes.map((route) => {
          const { options, render } = descriptors[route.key]!;
          const icon = options.icon ? { type: "imageSource" as const, imageSource: options.icon } : undefined;
          const iosIcon = options.sfSymbol
            ? { type: "sfSymbol" as const, name: options.sfSymbol }
            : icon && { ...icon, renderingMode: "template" as const };
          return (
            <Tabs.Screen
              key={route.key}
              screenKey={route.key}
              title={options.title ?? route.name}
              tabBarItemAccessibilityLabel={options.accessibilityLabel}
              tabBarItemTestID={options.testID}
              ios={{
                role: hasSearchTabs ? options.role : undefined,
                automaticallyActivatesSearch: options.activatesSearch,
                icon: iosIcon,
                // Keep manual safe-area handling on custom-header tabs so UIKit doesn't double-inset top padding.
                overrideScrollViewContentInsetAdjustmentBehavior: options.role === "search",
              }}
              android={{
                icon,
                standardAppearance: palette
                  ? {
                      tabBarBackgroundColor: palette.background,
                      tabBarItemLabelVisibilityMode: "labeled",
                      tabBarItemActiveIndicatorColor: palette.indicator,
                      normal: { tabBarItemIconColor: palette.muted, tabBarItemTitleFontColor: palette.muted as string },
                      selected: { tabBarItemIconColor: palette.tint, tabBarItemTitleFontColor: palette.foreground as string },
                    }
                  : undefined,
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
