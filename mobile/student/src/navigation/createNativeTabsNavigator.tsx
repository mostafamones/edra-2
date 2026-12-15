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
import { useState } from "react";
import { type ColorValue, type ImageSourcePropType, Platform } from "react-native";
import { Tabs } from "react-native-screens";

/**
 * Route adapter onto react-native-screens' native tabs: UITabBarController on iOS (the floating Liquid Glass
 * tab bar on iOS 26, the classic bar on earlier versions) and Material bottom navigation on Android. Mirrors
 * the instructor companion's adapter without its search and action tabs.
 */
export type NativeTabsOptions = {
  title?: string;
  /** Template image; tinted by the system. */
  icon?: ImageSourcePropType;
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
  };

function NativeTabsNavigator({ id, initialRouteName, backBehavior, children, screenOptions, screenListeners, layout, palette }: Props) {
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

  return (
    <NavigationContent>
      <Tabs.Host
        colorScheme={palette?.scheme}
        navStateRequest={{ selectedScreenKey: focused.key, baseProvenance: provenance }}
        rejectStaleNavStateUpdates
        ios={Platform.OS === "ios" && palette ? { tabBarTintColor: palette.tint } : undefined}
        onTabSelected={({ nativeEvent }) => {
          setProvenance((current) => Math.max(current, nativeEvent.provenance));
          const route = state.routes.find((r) => r.key === nativeEvent.selectedScreenKey);
          if (route && route.key !== focused.key) navigation.dispatch({ ...TabActions.jumpTo(route.name), target: state.key });
        }}
        onTabSelectionRejected={({ nativeEvent }) => setProvenance((current) => Math.max(current, nativeEvent.provenance))}
      >
        {state.routes.map((route) => {
          const { options, render } = descriptors[route.key]!;
          const icon = options.icon ? { type: "imageSource" as const, imageSource: options.icon } : undefined;
          return (
            <Tabs.Screen
              key={route.key}
              screenKey={route.key}
              title={options.title ?? route.name}
              tabBarItemAccessibilityLabel={options.accessibilityLabel}
              tabBarItemTestID={options.testID}
              ios={{ icon: icon && { ...icon, renderingMode: "template" } }}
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
