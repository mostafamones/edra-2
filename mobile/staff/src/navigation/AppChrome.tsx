import { CommonActions, type NavigationHelpers, type ParamListBase, type StackNavigationState } from '@react-navigation/native'
import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack'
import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, Platform, PlatformColor, StyleSheet, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { SafeAreaView } from 'react-native-screens/experimental'
import type { AppChrome, ShellTab, StackProps, TabsProps } from '../app/contract.ts'
import { openedTabs } from '../app/deferred.ts'
import { PageHeader } from '../chrome/PageHeader'
import { setRouteLeaving } from '../chrome/navState.ts'
import { useTheme } from '../design/theme.ts'
import { useBoldText } from '../platform/chrome/boldText.ts'
import { featureIconSource } from '../platform/chrome/FeatureIcon.tsx'
import { pointSized } from './barIcon.ts'
import { NAV_SPACE, ShellNav } from './ShellNav.tsx'
import { createNativeTabsNavigator } from './createNativeTabsNavigator.tsx'
import { modalRouteOptions, type ShellTabsParamList } from './routes.ts'
import { sameTabScene, type TabSceneProps } from './tabScene.ts'

const ShellTabs = createNativeTabsNavigator<ShellTabsParamList>()
const NativeStack = createNativeStackNavigator()
const SHELL_ROUTES = {
  home: 'HomeTab', teaching: 'TeachingTab', assessments: 'AssessmentsTab', students: 'StudentsTab', concerns: 'ConcernsTab',
} as const
const ROOT = 'Root'

/** A catalog icon declared at the native bar item's point size. */
export const barIconSource = (name: string, bold = false) => pointSized(Image.resolveAssetSource(featureIconSource(name, bold))!)

/** One tab's content; hidden tabs skip the shell's re-renders (see `sameTabScene`). */
const TabScene = memo(({ children }: TabSceneProps) => children, sameTabScene)

function Tabs({ selected, onSelect, tabs, barHidden, nativeBarHidden, shellNav, revision }: TabsProps) {
  const bold = useBoldText()
  // A tab's content (and its screens' code) mounts when the tab is first selected, then stays mounted.
  const [opened, setOpened] = useState<ReadonlySet<ShellTab>>(() => new Set([selected]))
  const nextOpened = openedTabs(opened, selected)
  if (nextOpened !== opened) setOpened(nextOpened)
  const navigator = (
    <ShellTabs.Navigator
      initialRouteName={SHELL_ROUTES[selected]}
      selectedRoute={SHELL_ROUTES[selected]}
      onSelectRoute={(name) => {
        const tab = tabs.find(({ key }) => SHELL_ROUTES[key] === name)
        if (tab) onSelect(tab.key)
      }}
      backBehavior="none"
      tabBarHidden={nativeBarHidden || barHidden}
    >
      {tabs.map(({ key, title, icon, content }) => (
        <ShellTabs.Screen key={key} name={SHELL_ROUTES[key]} options={{ title, iconOnly: true, icon: barIconSource(icon, bold), testID: `${key}-tab` }}>
          {() => (
            <TabScene active={key === selected} revision={revision}>
              {!nextOpened.has(key) ? null : Platform.OS === 'android' ? <TabBottomArea>{content}</TabBottomArea> : content}
            </TabScene>
          )}
        </ShellTabs.Screen>
      ))}
    </ShellTabs.Navigator>
  )
  if (!shellNav) return navigator
  return (
    <NavSpaceContext.Provider value={shellNav.hidden ? 0 : NAV_SPACE}>
      <View style={styles.fill}>
        {navigator}
        <ShellNav {...shellNav} />
      </View>
    </NavSpaceContext.Provider>
  )
}

/**
 * iOS: the navigation bar and the screen behind it take the page's own semantic background. Otherwise native-stack
 * paints the React Navigation theme's `card` (dark `rgb(18,18,18)`) as an opaque bar with a hairline, a grey slab
 * above the page. The bar stays native: system back, glass bar buttons and safe-area layout are unchanged.
 */
export function pageBackground(name: 'systemBackground' | 'systemGroupedBackground'): NativeStackNavigationOptions {
  if (Platform.OS !== 'ios') return {}
  const backgroundColor = PlatformColor(name)
  // native-stack types the header colour as a string; it forwards it to react-native-screens' `ColorValue` prop.
  return { headerStyle: { backgroundColor: backgroundColor as unknown as string }, headerShadowVisible: false, contentStyle: { backgroundColor } }
}

// An editor with unsaved work decides leaving itself (Cancel with a confirmation); Android back is its BackHandler.
const guardedRouteOptions = { title: '', gestureEnabled: false, headerBackVisible: false } as const
// A screen with its own horizontal drags (swipe-to-reply) keeps the system back swipe to the leading edge.
const edgeBackRouteOptions = { title: '', fullScreenGestureEnabled: false } as const
// A chat thread scrolls under a transparent bar and fades itself out behind the bar's buttons (its own soft edge;
// the system edge effect is off so the two never stack). iOS only: Android keeps its opaque top app bar.
const overlayHeaderOptions: NativeStackNavigationOptions = Platform.OS === 'ios'
  ? { headerTransparent: true, headerStyle: { backgroundColor: 'transparent' }, headerShadowVisible: false, scrollEdgeEffects: { top: 'hidden', bottom: 'hidden' } }
  : {}

// Pushed Sessions routes (attendance) draw on `systemBackground`.
const routeOptions = { headerBackButtonDisplayMode: 'minimal', ...pageBackground('systemBackground') } as const

/** Native insets include the tab interface on Android and the controller's safe area on iOS. */
export function TabBottomArea({ children }: { children: ReactNode }) {
  const theme = useTheme()
  return <SafeAreaView style={[styles.fill, { backgroundColor: theme.canvas }]} edges={{ bottom: true }}>{children}</SafeAreaView>
}

function RouteContent({ children }: { children: ReactNode }) {
  return Platform.OS === 'ios' ? <SafeAreaProvider>{children}</SafeAreaProvider> : children
}

/** Space the shell's floating navigation bar takes above the safe area; 0 while it is hidden. */
export const NavSpaceContext = createContext(0)

export function useRouteBottomInset() {
  const { bottom } = useSafeAreaInsets()
  const nav = useContext(NavSpaceContext)
  // Android's native inset view already moves the whole page above the tab bar.
  return (Platform.OS === 'ios' ? bottom : 0) + nav
}

function Stack({ root, routes, onPop }: StackProps) {
  const theme = useTheme()
  const stackOptions: NativeStackNavigationOptions = Platform.OS === 'ios'
    ? routeOptions
    : {
        ...routeOptions,
        headerStyle: { backgroundColor: theme.canvas },
        headerShadowVisible: false,
        headerTintColor: theme.text,
        contentStyle: { backgroundColor: theme.canvas },
      }
  return (
    <NativeStack.Navigator
      screenOptions={stackOptions}
      layout={({ state, navigation, children }) => (
        <StackState state={state} navigation={navigation} routes={routes} onPop={onPop}>
          {children}
        </StackState>
      )}
    >
      <NativeStack.Screen name={ROOT} options={{ headerShown: false }}
        // The root appearing over a pushed route (back button or swipe start) brings the floating bar back with the
        // transition; a cancelled swipe makes the root disappear again.
        listeners={{ transitionStart: (event) => setRouteLeaving(!event.data.closing && routes.length > 0) }}>
        {() => root}
      </NativeStack.Screen>
      {routes.map(({ key, element, modal, guarded, edgeBack, overlayHeader }) => (
        <NativeStack.Screen key={key} name={`Route:${key}`}
          options={modal ? modalRouteOptions : guarded ? { ...guardedRouteOptions, ...(overlayHeader ? overlayHeaderOptions : {}) }
            : key.startsWith('assignment:') ? { ...edgeBackRouteOptions, headerShown: false }
            : { ...(edgeBack ? edgeBackRouteOptions : { title: '' }), ...(overlayHeader ? overlayHeaderOptions : {}) }}>
          {() => <RouteContent>{element}</RouteContent>}
        </NativeStack.Screen>
      ))}
    </NativeStack.Navigator>
  )
}

function StackState({ state, navigation, routes, onPop, children }: Pick<StackProps, 'routes' | 'onPop'> & {
  state: StackNavigationState<ParamListBase>
  navigation: NavigationHelpers<ParamListBase>
  children: ReactNode
}) {
  const synchronized = useRef<readonly string[] | null>(null)
  // The navigator commits added/removed screen definitions before processing this reset.
  useEffect(() => {
    const desired = [ROOT, ...routes.map(({ key }) => `Route:${key}`)]
    const active = state.routes.slice(0, state.index + 1)
    const samePrefix = active.every((route, index) => route.name === desired[index])
    if (samePrefix && active.length === desired.length) {
      synchronized.current = desired
      return
    }

    const previous = synchronized.current
    synchronized.current = null
    if (
      previous?.length === desired.length && previous.every((name, index) => name === desired[index])
      && samePrefix && active.length < desired.length
    ) {
      // The desired path stayed the same, and native shortened a previously synchronized path.
      onPop(active.length - 1)
      return
    }

    const keys = new Map(active.map((route) => [route.name, route.key]))
    navigation.dispatch({
      ...CommonActions.reset({
        ...state,
        index: desired.length - 1,
        routes: desired.map((name) => ({ name, key: keys.get(name) })),
      }),
      target: state.key,
    })
  }, [navigation, onPop, routes, state])
  return children
}

export const appChrome: AppChrome = { Tabs, Stack, PageHeader, modalRoutes: true }

const styles = StyleSheet.create({ fill: { flex: 1 } })
