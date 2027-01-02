import { BottomSheet, Button, Group, Host, NavigationStack, ProgressView, RNHostView, Text, Toolbar, ToolbarItem, VStack } from '@expo/ui/swift-ui'
import {
  accessibilityLabel, createModifier, disabled, font, ignoreSafeArea, foregroundStyle, interactiveDismissDisabled, lineLimit, navigationBarTitleDisplayMode, navigationTitle,
  presentationBackground, presentationDetents, presentationDragIndicator, searchable, background as backgroundModifier,
} from '@expo/ui/swift-ui/modifiers'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, View, type ColorValue } from 'react-native'
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import type { BarItem, HeaderProps } from '../../features/sessions/screens/platform.ts'
import { useTheme } from '../../design/theme.ts'
import { useSearchText } from './Bars.ios.tsx'
import { FeatureIcon } from './FeatureIcon.tsx'
import { FullScreen, SheetContent } from './FullScreen.tsx'
import { HalfSheet } from './HalfSheet.ios.tsx'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { SheetBarContext, SheetSubtitleContext, SheetUnderBarContext, type FeatureSheetProps } from './sheetTypes.ts'

const sheetSubtitleAvailable = requireOptionalNativeModule('EdraSheetTitle') != null

function Action({ item }: { item: BarItem }) {
  if (item.busy) return <ProgressView modifiers={[accessibilityLabel('In progress')]} />
  if (item.icon === 'chevron-left' || item.icon === 'hugeicons-chevron-left') {
    // Back is the system glyph (owner-approved, standard system UI); using systemImage avoids a nested RNHostView in ToolbarItem that breaks sheet body touch dispatch on iOS.
    return (
      <Button
        label={item.title}
        systemImage="chevron.backward"
        onPress={item.onPress}
        modifiers={[accessibilityLabel(item.title), disabled(!!item.disabled)]}
      />
    )
  }
  if (item.icon === 'cancel-01' || item.icon === 'hugeicons-cancel-01') {
    // Close is the system xmark (standard system UI) for the same reason: an RNHostView glyph here swallows body touches.
    return <Button label={item.title} systemImage="xmark" onPress={item.onPress} modifiers={[accessibilityLabel(item.title), disabled(!!item.disabled)]} />
  }
  if (item.icon) {
    return (
      <Button onPress={item.onPress} modifiers={[accessibilityLabel(item.title), disabled(!!item.disabled)]}>
        <RNHostView matchContents><FeatureIcon name={item.icon} size={20} /></RNHostView>
      </Button>
    )
  }
  return <Button label={item.title} onPress={item.onPress} modifiers={[disabled(!!item.disabled)]} />
}

/** The sheet's own SwiftUI navigation bar, as the Swift app's `NavigationStack` inside each sheet. */
function SheetBar({ bar, identity, background, children }: { bar?: HeaderProps; identity?: string; background: ColorValue; children: ReactNode }) {
  const search = bar?.search
  const subtitle = bar?.subtitle || identity
  // Use the system subtitle only in builds that register the native modifier.
  const systemSubtitle = sheetSubtitleAvailable && !!subtitle
  const { query, onChange } = useSearchText(search?.value ?? '', search?.onChange)
  return (
    <NavigationStack modifiers={[backgroundModifier(background, { ignoresSafeAreaEdges: 'all' })]}>
      <Toolbar modifiers={[
        navigationTitle(bar?.title ?? ''),
        navigationBarTitleDisplayMode('inline'),
        ...(systemSubtitle ? [createModifier('navigationSubtitle', { subtitle })] : []),
        // shortcut: SDK 58 `searchable` has no `displayMode: .always` or `.onSubmit(of: .search)`; screens debounce
        // the query instead. Add a registered custom modifier if device review needs either.
        ...(search ? [searchable(query, { placement: 'navigationBarDrawer', prompt: search.placeholder, onChange })] : []),
      ]}>
        {/* The body runs under the bar so a page's scroll view can pass beneath it (see `SheetBody`). */}
        <Group modifiers={[ignoreSafeArea({ edges: 'vertical' })]}>
          <RNHostView><View style={styles.fill}>{children}</View></RNHostView>
        </Group>
        <Toolbar.Content>
          {/* A subtitle replaces the plain title with a two-line principal item (SDK 58 has no navigationSubtitle).
              Never combine a principal item with a trailing item inside a sheet toolbar: on iOS that stops the sheet
              body from taking touches. Linked sheets render SheetIdentity inside the body instead. */}
          {!systemSubtitle && !!bar?.subtitle && !bar?.trailing && (
            <ToolbarItem placement="principal">
              <VStack spacing={0} modifiers={[accessibilityLabel(`${bar.title}, ${bar.subtitle}`)]}>
                <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(1)]}>{bar.title}</Text>
                <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), lineLimit(1)]}>{bar.subtitle}</Text>
              </VStack>
            </ToolbarItem>
          )}
          {bar?.leading && <ToolbarItem placement="cancellationAction"><Action item={bar.leading} /></ToolbarItem>}
          {bar?.trailing && <ToolbarItem placement={bar.trailing.role === 'confirm' ? 'confirmationAction' : 'topBarTrailing'}><Action item={bar.trailing} /></ToolbarItem>}
        </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  )
}

/**
 * The sheet content, laid out under the bar and to the sheet's bottom edge. Unless a top `ScrollEdge` claims that space
 * (`useSheetUnderBar`), it is padded back to between the bar and the home indicator, so pages read zero insets as
 * before. A claiming page reads the real bottom inset and its scroll view is inset under the bar natively.
 */
function SheetBody({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const [claims, setClaims] = useState(0)
  const claim = useCallback(() => {
    setClaims((count) => count + 1)
    return () => setClaims((count) => count - 1)
  }, [])
  const claimed = claims > 0
  const top = insets.top
  const underBar = useMemo(() => ({ top, claim }), [top, claim])
  const pageInsets = useMemo(() => ({ ...insets, top: 0, bottom: claimed ? insets.bottom : 0 }), [insets, claimed])
  return (
    <SheetUnderBarContext.Provider value={underBar}>
      <SafeAreaInsetsContext.Provider value={pageInsets}>
        <View style={[styles.fill, !claimed && { paddingTop: top, paddingBottom: insets.bottom }]}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </SheetUnderBarContext.Provider>
  )
}

function PageSheet({ visible, detent = 'large', children, onDismiss, dismissDisabled, notifyOnClose, background }: FeatureSheetProps) {
  const theme = useTheme()
  const surface = background ?? theme.canvas
  const [bar, setBar] = useState<HeaderProps>()
  const [identity, setIdentity] = useState<string>()
  return (
    <Host style={styles.anchor}>
      <BottomSheet
        isPresented={visible}
        onIsPresentedChange={() => {}}
        onDismiss={() => {
          if (visible || notifyOnClose) onDismiss()
        }}
      >
        <Group modifiers={[
          presentationDetents([detent]),
          presentationDragIndicator(dismissDisabled ? 'hidden' : 'visible'),
          interactiveDismissDisabled(!!dismissDisabled),
          // One surface behind the bar, the body and the home-indicator inset, instead of the default sheet material around an opaque body.
          presentationBackground(surface),
        ]}>
          <SheetBar bar={bar} identity={identity} background={surface}>
            <View style={[styles.fill, { backgroundColor: surface }]}>
              <SafeAreaProvider>
                <SheetBarContext.Provider value={setBar}>
                  <SheetSubtitleContext.Provider value={sheetSubtitleAvailable ? setIdentity : undefined}>
                    <SheetContent><SheetBody>{visible && children}</SheetBody></SheetContent>
                  </SheetSubtitleContext.Provider>
                </SheetBarContext.Provider>
              </SafeAreaProvider>
            </View>
          </SheetBar>
        </Group>
      </BottomSheet>
    </Host>
  )
}

export function FeatureSheet(props: FeatureSheetProps) {
  if (props.fullScreen) return <FullScreen {...props} />
  // Medium sheets attach to the screen's bottom edge (iOS 26 floats system sheets below full height).
  return props.detent === 'medium' ? <HalfSheet {...props} /> : <PageSheet {...props} />
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', width: 0, height: 0 },
  fill: { flex: 1 },
})
