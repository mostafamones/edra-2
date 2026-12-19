import { requireNativeView, requireOptionalNativeModule } from "expo";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Context,
  type ReactNode,
  type Ref,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type HostInstance,
  type ViewProps,
} from "react-native";
import { NavigationContainerRefContext, NavigationContext, NavigationRouteContext } from "@react-navigation/native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { LAYOUT, RADII, SPACING } from "../tokens/spacing.ts";
import { Hairline } from "./Hairline.tsx";
import { SheetStack, sheetKeyboardPadding, sheetTitleStartInset } from "./sheetStack.ts";
import { Text } from "./Text.tsx";

export type SheetProps = {
  /** Controlled: `onClose` must set this to `false`. */
  visible: boolean;
  title: string;
  /** Close button, scrim, Android back and (iOS) a completed swipe-down. Not called while `dismissDisabled`. */
  onClose: () => void;
  scrollable?: boolean;
  scrollKey?: string;
  scrollPosition?: { y: number };
  /** Blocks every dismissal gesture and the close button (for example while saving). */
  dismissDisabled?: boolean;
  children: ReactNode;
  footer?: ReactNode;
};

/**
 * Platform-native sheet:
 * - iOS: native `pageSheet` modal. Swipe-down dismissal is enabled unless `dismissDisabled` (React Native
 *   disables it by default); a completed swipe calls `onClose`. If the owner keeps `visible`, the sheet is
 *   presented again so native and React state never disagree.
 * - Android: a bottom sheet with scrim, drag handle and back handling, drawn in the app window by
 *   `SheetHost`. A React Native `Modal` would open a separate edge-to-edge dialog window that neither
 *   resizes for the keyboard nor reports it, so its inputs and footer would sit under the keyboard.
 */
export function Sheet(props: SheetProps) {
  return Platform.OS === "ios" ? <IOSSheet {...props} /> : <AndroidSheet {...props} />;
}

const NativeClose = Platform.OS === "ios" && requireOptionalNativeModule("EdraSheet")
  ? requireNativeView<ViewProps & {
      contentHeight: number;
      dark: boolean;
      disabled: boolean;
      label: string;
      onCloseRequest: () => void;
    }>("EdraSheet")
  : null;

/** A group of rows on the same surface as its parent sheet. */
export function SheetRows({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={[styles.rows, { borderColor: colors.border }]}>{children}</View>;
}

function IOSSheet(props: SheetProps) {
  const { visible, title, onClose, dismissDisabled = false } = props;
  const { reducedMotion } = useTheme();
  const [presentation, setPresentation] = useState(0);

  const close = () => {
    if (!dismissDisabled) onClose();
  };
  // With swipe dismissal allowed, React Native calls this only after UIKit has dismissed the sheet;
  // with it disallowed, only for an attempted swipe, which is ignored.
  const requestClose = () => {
    if (dismissDisabled) return;
    onClose();
    setPresentation((n) => n + 1);
  };

  return (
    <Modal
      key={presentation}
      visible={visible}
      presentationStyle="pageSheet"
      // The modal's default white backdrop also covers UIKit's sheet material.
      animationType={reducedMotion ? "none" : "slide"}
      allowSwipeDismissal={!dismissDisabled}
      onRequestClose={requestClose}
    >
      <SafeAreaProvider>
        <KeyboardAvoidingView behavior="padding" style={styles.flex}>
          <SheetCard {...props} title={title} onDismiss={close} platform="ios" />
        </KeyboardAvoidingView>
      </SafeAreaProvider>
    </Modal>
  );
}

function SheetCard({
  title,
  visible,
  scrollKey,
  scrollPosition,
  scrollable = true,
  dismissDisabled = false,
  children,
  footer,
  onDismiss,
  platform,
  keyboardVisible = false,
  titleRef,
}: SheetProps & {
  onDismiss: () => void;
  platform: "ios" | "android";
  keyboardVisible?: boolean;
  titleRef?: Ref<HostInstance>;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isIOS = platform === "ios";

  const [headerHeight, setHeaderHeight] = useState(LAYOUT.minTapTarget + 2 * SPACING.sm);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  // UIKit adds the bottom safe area to a custom detent. Measure the unbounded scroll content,
  // never the viewport, so a short sheet can grow again when its data changes.
  const contentHeight = headerHeight + bodyHeight + (footer ? footerHeight : 0) + 2;
  const offset = useMemo(() => ({ x: 0, y: scrollPosition?.y ?? 0 }), [scrollPosition]);
  const body = scrollable ? (
    <ScrollView
      key={scrollKey}
      onContentSizeChange={isIOS ? (_, height) => setBodyHeight(height) : undefined}
      contentOffset={scrollPosition ? offset : undefined}
      scrollEventThrottle={scrollPosition ? 16 : undefined}
      onScroll={scrollPosition && visible ? (event) => {
        scrollPosition.y = Math.max(0, event.nativeEvent.contentOffset.y);
      } : undefined}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={styles.staticContent} onLayout={isIOS ? (event) => setBodyHeight(event.nativeEvent.layout.height) : undefined}>{children}</View>
  );

  return (
    <View
      collapsable={isIOS ? undefined : false}
      style={[
        styles.sheet,
        isIOS ? styles.sheetIOS : styles.sheetAndroid,
        {
          backgroundColor: colors.surface,
          paddingBottom: isIOS ? insets.bottom : keyboardVisible ? SPACING.md : Math.max(insets.bottom, SPACING.md),
        },
      ]}
    >
      {!isIOS ? (
        <View style={styles.handleWrap} accessible={false} importantForAccessibility="no-hide-descendants">
          <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
        </View>
      ) : null}

      <View style={styles.header} onLayout={isIOS ? (event) => setHeaderHeight(event.nativeEvent.layout.height) : undefined}>
        <Text
          ref={titleRef}
          variant="section"
          accessibilityRole="header"
          style={[styles.title, isIOS ? { paddingStart: sheetTitleStartInset(platform) } : null]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {isIOS && NativeClose ? (
          <NativeClose
            style={styles.closeButton}
            dark={colors.scheme === "dark"}
            contentHeight={contentHeight}
            label={`Close ${title}`}
            disabled={dismissDisabled}
            onCloseRequest={onDismiss}
          />
        ) : (
          <Pressable
            onPress={onDismiss}
            disabled={dismissDisabled}
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
            accessibilityState={{ disabled: dismissDisabled }}
            hitSlop={8}
            style={({ pressed }) => [
              styles.closeButton,
              pressed && !dismissDisabled ? { backgroundColor: colors.surfaceMuted } : null,
              dismissDisabled ? styles.disabled : null,
            ]}
          >
            <Icon name="cancel-01" size={20} color={colors.foreground} />
          </Pressable>
        )}
      </View>

      <Hairline />
      <View style={styles.bodyWrap}>{body}</View>

      {footer ? (
        <>
          <Hairline />
          <View style={styles.footer} onLayout={isIOS ? (event) => setFooterHeight(event.nativeEvent.layout.height) : undefined}>{footer}</View>
        </>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------- Android

const SheetHostContext = createContext<SheetStack | null>(null);

/**
 * Hosts Android sheets above the app (wrap the navigation root once). While a sheet is open the content
 * behind it is hidden from TalkBack and the top sheet receives the system back button. Renders only its
 * children on iOS.
 */
export function SheetHost({ children }: { children: ReactNode }) {
  const [stack] = useState(() => new SheetStack());
  const entries = useSyncExternalStore(stack.subscribe, stack.snapshot);
  const open = entries.length > 0;

  useEffect(() => {
    if (Platform.OS === "ios" || !open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => stack.back());
    return () => subscription.remove();
  }, [open, stack]);

  if (Platform.OS === "ios") return <>{children}</>;
  return (
    <SheetHostContext.Provider value={stack}>
      <View
        collapsable={false}
        style={styles.flex}
        pointerEvents={open ? "none" : "auto"}
        importantForAccessibility={open ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={open}
      >
        {children}
      </View>
      {entries.map(([id, entry], index) => {
        const isTop = index === entries.length - 1;
        return (
          <View
            key={id}
            collapsable={false}
            style={StyleSheet.absoluteFill}
            pointerEvents={isTop ? "box-none" : "none"}
            importantForAccessibility={isTop ? "yes" : "no-hide-descendants"}
            accessibilityElementsHidden={!isTop}
            accessibilityViewIsModal={isTop}
          >
            {entry.element}
          </View>
        );
      })}
    </SheetHostContext.Provider>
  );
}

/** Contexts a sheet's content may read from the screen that presents it (it renders in `SheetHost`). */
const BRIDGED_CONTEXTS: readonly Context<unknown>[] = [
  NavigationContainerRefContext as Context<unknown>,
  NavigationContext as Context<unknown>,
  NavigationRouteContext as Context<unknown>,
];

function Bridge({ values, children }: { values: readonly unknown[]; children: ReactNode }) {
  return BRIDGED_CONTEXTS.reduceRight<ReactNode>(
    (inner, context, index) => <context.Provider value={values[index]}>{inner}</context.Provider>,
    children,
  );
}

let nextSheetId = 0;

function AndroidSheet(props: SheetProps) {
  const stack = useContext(SheetHostContext);
  if (!stack) throw new Error("Sheet requires a SheetHost around the app on Android");
  const [id] = useState(() => ++nextSheetId);
  // Stays presented until the exit animation finishes.
  const [presented, setPresented] = useState(props.visible);
  if (props.visible && !presented) setPresented(true);
  const bridged = BRIDGED_CONTEXTS.map((context) => useContext(context));
  const { dismissDisabled = false, onClose } = props;

  useLayoutEffect(() => {
    stack.set(
      id,
      presented
        ? {
            element: (
              <Bridge values={bridged}>
                <AndroidSheetSurface {...props} onExited={() => setPresented(false)} />
              </Bridge>
            ),
            onBack: () => {
              if (!dismissDisabled) onClose();
            },
          }
        : null,
    );
  });
  useEffect(() => () => stack.set(id, null), [stack, id]);
  return null;
}

function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => (Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0));
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

function AndroidSheetSurface(props: SheetProps & { onExited: () => void }) {
  const { visible, dismissDisabled = false, onClose, onExited } = props;
  const { colors, reducedMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const progress = useRef(new Animated.Value(0)).current;
  const [cardHeight, setCardHeight] = useState(600);
  const titleRef = useRef<HostInstance>(null);

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reducedMotion ? 0 : visible ? 260 : 200,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (!finished) return;
      if (visible) {
        if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, "focus");
      } else {
        onExited();
      }
    });
    return () => animation.stop();
  }, [visible]);

  const close = () => {
    if (!dismissDisabled) onClose();
  };
  // A scrim tap never discards the sheet while dismissal is disabled, but still lowers the keyboard.
  const tapScrim = () => (dismissDisabled ? Keyboard.dismiss() : close());

  return (
    <View
      style={[styles.androidRoot, { paddingTop: insets.top, paddingBottom: sheetKeyboardPadding(keyboard, insets.bottom) }]}
      pointerEvents={visible ? "auto" : "none"}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim, opacity: progress }]}>
        <Pressable style={styles.flex} onPress={tapScrim} accessible={false} importantForAccessibility="no" />
      </Animated.View>
      <Animated.View
        onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
        style={[
          styles.androidCardWrap,
          { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [cardHeight, 0] }) }] },
        ]}
      >
        <SheetCard {...props} onDismiss={close} platform="android" keyboardVisible={keyboard > 0} titleRef={titleRef} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  androidRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  androidCardWrap: {
    maxHeight: "88%",
  },
  rows: { borderWidth: 1, borderRadius: RADII.md, overflow: "hidden" },
  sheet: { overflow: "hidden" },
  sheetIOS: {
    flex: 1,
  },
  sheetAndroid: {
    flexShrink: 1,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.xxs,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: RADII.pill,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: LAYOUT.screenInset,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  title: {
    flex: 1,
  },
  closeButton: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    marginEnd: -SPACING.xs,
  },
  disabled: {
    opacity: 0.4,
  },
  bodyWrap: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: LAYOUT.screenInset,
    gap: SPACING.md,
  },
  staticContent: {
    padding: LAYOUT.screenInset,
    gap: SPACING.md,
  },
  footer: {
    paddingHorizontal: LAYOUT.screenInset,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
});
