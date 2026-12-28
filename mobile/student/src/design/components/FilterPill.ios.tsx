import { Capsule, Host, Rectangle } from "@expo/ui/swift-ui";
import { animation, Animation, foregroundStyle, frame, glassEffect, offset } from "@expo/ui/swift-ui/modifiers";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import {
  ICON_READY_FALLBACK_MS,
  MENU_FADE_RANGE,
  MORPH_MS,
  REPLICA_FADE_RANGE,
  canBeginMorphOpen,
  initialMorphPhase,
  isMorphExpanded,
  isMorphOverlayVisible,
  nextPhaseOnCloseAnimationEnd,
  nextPhaseOnDismiss,
  type MorphPhase,
} from "./filterPillMorph.ts";
import { placeMenu, type Rect } from "./menuPlacement.ts";
import { Text } from "./Text.tsx";

const supportsGlass = isLiquidGlassAvailable();
const OPEN_EASING = Easing.out(Easing.quad);
const CLOSE_EASING = Easing.out(Easing.cubic);
const RADIUS = 20;

export type FilterPillItem =
  | { key: string; divider: true }
  | {
      key: string;
      title: string;
      icon?: IconName;
      checked?: boolean;
      disabled?: boolean;
      destructive?: boolean;
      onPress: () => void;
    };

export type FilterPillProps = {
  title: string;
  accessibilityLabel: string;
  icon?: IconName;
  /** Menu items shown in the anchored Liquid Glass popup. Mutually exclusive with `onPress`. */
  items?: readonly FilterPillItem[];
  /** Custom tap handler (e.g. opening the Academies sheet) instead of the anchored popup. */
  onPress?: () => void;
  /** Optional subtle highlight for active/filtered state. */
  active?: boolean;
};

export type FilterChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
  accessibilityLabel?: string;
};

export function GlassCapsule({
  interactive,
  tintColor,
  children,
  style,
}: {
  interactive?: boolean;
  tintColor?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { scheme } = useTheme();
  if (supportsGlass) {
    return (
      <GlassView
        isInteractive={interactive}
        glassEffectStyle="regular"
        tintColor={tintColor}
        colorScheme={scheme}
        style={[styles.capsule, style]}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.capsule, tintColor ? { backgroundColor: tintColor } : null, style]}>
      {!tintColor ? (
        <Host pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Capsule modifiers={[foregroundStyle({ type: "material", material: "ultraThin" })]} />
        </Host>
      ) : null}
      {children}
    </View>
  );
}

/**
 * Liquid Glass filter select pill ported from the staff app: draws its trigger on genuine glass and
 * opens an anchored morphing glass popup over it on iOS 26+, with material fallback on iOS 17-25.
 */
export function FilterPill({ title, accessibilityLabel, items, onPress, icon, active = false }: FilterPillProps) {
  const { reducedMotion } = useTheme();
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const opened = useRef(0);
  const [menu, setMenu] = useState<{ id: number; anchor: Rect; covered: boolean; morph: boolean }>();

  useEffect(() => {
    if (menu && !items?.length) setMenu(undefined);
  }, [menu, items?.length]);

  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    if (!items?.length || menu) return;
    trigger.current?.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) return;
      const morph = supportsGlass && !reducedMotion;
      // Keep the trigger visible until the modal is presented, measured, and its icons decoded so the
      // open handoff never flashes an empty gap or missing glyphs.
      setMenu((current) =>
        current ? current : { id: ++opened.current, anchor: { x, y, width, height }, covered: false, morph },
      );
    });
  };

  const cover = (id: number) =>
    setMenu((current) => (current?.id !== id || current.covered ? current : { ...current, covered: true }));

  const uncover = (id: number) =>
    setMenu((current) => (current?.id !== id || !current.covered ? current : { ...current, covered: false }));

  const settle = (id: number) =>
    setMenu((current) => (current?.id !== id ? current : undefined));

  const menuOpen = Boolean(menu && items?.length);
  return (
    <>
      <Pressable
        ref={trigger}
        collapsable={false}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={items ? { expanded: menuOpen } : undefined}
        hitSlop={4}
        onPress={handlePress}
        style={({ pressed }) => [styles.pill, !supportsGlass && pressed && styles.pressed, menuOpen && menu?.covered && styles.hidden]}
      >
        <GlassCapsule interactive={onPress !== undefined && !items?.length} style={styles.pillFace}>
          <PillFace icon={icon} title={title} active={active} />
        </GlassCapsule>
      </Pressable>
      {menuOpen && menu && items ? (
        <AnchoredMenu
          key={menu.id}
          anchor={menu.anchor}
          items={items}
          label={accessibilityLabel}
          pillFace={menu.morph ? { icon, title, active } : undefined}
          onCover={() => cover(menu.id)}
          onUncover={() => uncover(menu.id)}
          onClosed={(action) => {
            if (menu.id !== opened.current) return;
            settle(menu.id);
            action?.();
          }}
        />
      ) : null}
    </>
  );
}

/** Liquid Glass toggleable filter chip (e.g. Active / Expired on Lessons). */
export function FilterChip({ label, selected, onPress, icon, accessibilityLabel }: FilterChipProps) {
  const { colors, scheme } = useTheme();
  const accent = scheme === "dark" ? "#026630" : "#008236";
  const fg = selected ? "#FFFFFF" : colors.foreground;
  return (
    <GlassCapsule interactive tintColor={selected ? accent : undefined} style={styles.pill}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ selected }}
        hitSlop={4}
        style={({ pressed }) => [styles.pillFace, !supportsGlass && pressed && styles.pressed]}
      >
        {icon ? <Icon name={icon} size={16} color={fg} /> : null}
        <Text variant="label" numberOfLines={1} style={[styles.pillText, { color: fg }]}>
          {label}
        </Text>
      </Pressable>
    </GlassCapsule>
  );
}

type PillFaceSpec = { icon?: IconName; title: string; active: boolean };

function PillFace({
  icon,
  title,
  active,
  onLeadingReady,
  onChevronReady,
}: PillFaceSpec & { onLeadingReady?: () => void; onChevronReady?: () => void }) {
  const { colors } = useTheme();
  const fg = active ? colors.primary : colors.foreground;
  return (
    <>
      {icon !== undefined ? <Icon name={icon} size={18} color={fg} onLoadEnd={onLeadingReady} /> : null}
      <Text variant="label" numberOfLines={1} style={[styles.pillText, { color: fg }]}>
        {title}
      </Text>
      <View style={styles.down}>
        <Icon
          name="chevron-right"
          size={12}
          color={active ? colors.primary : colors.mutedForeground}
          onLoadEnd={onChevronReady}
        />
      </View>
    </>
  );
}

type AnchoredMenuProps = {
  anchor: Rect;
  items: readonly FilterPillItem[];
  label: string;
  pillFace?: PillFaceSpec;
  onCover(): void;
  onUncover(): void;
  onClosed(action?: () => void): void;
};

function AnchoredMenu({ anchor, items, label, pillFace, onCover, onUncover, onClosed }: AnchoredMenuProps) {
  const morph = pillFace !== undefined;
  const { colors, scheme } = useTheme();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const selected = useRef<ComponentRef<typeof View>>(null);
  const [shown, setShown] = useState(false);
  const [rect, setRect] = useState<Rect>();
  const [leadingReady, setLeadingReady] = useState(!pillFace || pillFace.icon === undefined);
  const [chevronReady, setChevronReady] = useState(!pillFace);
  const [phase, setPhase] = useState<MorphPhase>(() => initialMorphPhase(morph));
  const [visible, setVisible] = useState(true);
  const done = useRef(false);
  const closed = useRef(false);
  const focused = useRef(false);
  const pendingAction = useRef<(() => void) | undefined>(undefined);
  const onCoverRef = useRef(onCover);
  onCoverRef.current = onCover;
  const onUncoverRef = useRef(onUncover);
  onUncoverRef.current = onUncover;
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const progress = useRef(new Animated.Value(morph ? 0 : 1)).current;
  const iconsReady = leadingReady && chevronReady;
  const expanded = isMorphExpanded(morph, phase);
  const overlayVisible = isMorphOverlayVisible(morph, phase);

  const finishClosed = () => {
    if (closed.current) return;
    closed.current = true;
    const action = pendingAction.current;
    pendingAction.current = undefined;
    onClosedRef.current(action);
  };

  const dismiss = (action?: () => void) => {
    if (done.current) return;
    done.current = true;
    pendingAction.current = action;
    const next = nextPhaseOnDismiss(morph, phase);
    setPhase(next);
    if (next === "dismissed") {
      setVisible(false);
    }
  };

  useEffect(() => {
    if (phase !== "preparing" || !shown || rect === undefined || iconsReady) return;
    const timer = setTimeout(() => {
      setLeadingReady(true);
      setChevronReady(true);
    }, ICON_READY_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [phase, shown, rect, iconsReady]);

  useEffect(() => {
    if (!canBeginMorphOpen(phase, shown, rect !== undefined, iconsReady)) return;
    // Swap trigger visibility and modal overlay visibility in the same commit before expanding.
    onCoverRef.current();
    setPhase("open");
  }, [phase, shown, rect, iconsReady]);

  useEffect(() => {
    if (focused.current || !shown || phase !== "open" || !selected.current) return;
    focused.current = true;
    AccessibilityInfo.sendAccessibilityEvent(selected.current, "focus");
  }, [shown, phase]);

  useEffect(() => {
    if (!morph || (phase !== "open" && phase !== "closing")) return;
    const closing = phase === "closing";
    const anim = Animated.timing(progress, {
      toValue: closing ? 0 : 1,
      duration: MORPH_MS,
      easing: closing ? CLOSE_EASING : OPEN_EASING,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (nextPhaseOnCloseAnimationEnd(phase, finished) === "handoff") {
        // Uncover the trigger and hide the modal overlay in the same commit so the two glass
        // surfaces never stack for a frame while UIKit dismisses the modal.
        onUncoverRef.current();
        setPhase("handoff");
      }
    });
    return () => anim.stop();
  }, [morph, phase, progress]);

  useEffect(() => {
    if (phase !== "handoff") return;
    const frame = requestAnimationFrame(() => setVisible(false));
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  useEffect(() => {
    if (visible || shown) return;
    const timer = setTimeout(finishClosed, 100);
    return () => clearTimeout(timer);
  }, [visible, shown]);

  const size = useRef(window);
  useEffect(() => {
    if (size.current.width !== window.width || size.current.height !== window.height) dismiss();
  }, [window]);

  const keyboard = Keyboard.isVisible() ? Keyboard.metrics() : undefined;
  const floor = Math.min(window.height - insets.bottom, keyboard?.screenY ?? Infinity);
  const place = placeMenu(anchor, window, insets.top, floor);
  const glass = expanded && rect ? rect : anchor;

  return (
    <Modal
      transparent
      visible={visible}
      animationType={morph ? "none" : "fade"}
      onRequestClose={() => dismiss()}
      onDismiss={finishClosed}
      onShow={() => setShown(true)}
    >
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => dismiss()} />
      <View
        collapsable={false}
        pointerEvents={phase === "open" ? "box-none" : "none"}
        style={[StyleSheet.absoluteFill, !overlayVisible && styles.hidden]}
      >
        {morph ? (
          <Host colorScheme={scheme} pointerEvents="none" ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
            <Rectangle
              modifiers={[
                foregroundStyle("transparent"),
                frame({ width: glass.width, height: glass.height }),
                glassEffect({
                  glass: { variant: "regular" },
                  shape: "roundedRectangle",
                  cornerRadius: expanded ? RADIUS : anchor.height / 2,
                }),
                offset({ x: glass.x, y: glass.y }),
                frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
                animation(Animation.snappy({ duration: MORPH_MS / 1000 }), expanded),
              ]}
            />
          </Host>
        ) : null}
        {morph && pillFace ? (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pillFace,
              styles.replica,
              {
                left: anchor.x,
                top: anchor.y,
                width: anchor.width,
                height: anchor.height,
                opacity: progress.interpolate({
                  inputRange: [...REPLICA_FADE_RANGE],
                  outputRange: [1, 0],
                  extrapolate: "clamp",
                }),
              },
            ]}
          >
            <PillFace
              icon={pillFace.icon}
              title={pillFace.title}
              active={pillFace.active}
              onLeadingReady={() => setLeadingReady(true)}
              onChevronReady={() => setChevronReady(true)}
            />
          </Animated.View>
        ) : null}
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel={label}
          onAccessibilityEscape={() => dismiss()}
          onLayout={
            morph
              ? (event) => {
                  const next = event.nativeEvent.layout;
                  if (next.width <= 0 || next.height <= 0) return;
                  setRect((prev) =>
                    prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height
                      ? prev
                      : next,
                  );
                }
              : undefined
          }
          style={[
            styles.menu,
            place,
            morph && {
              opacity: progress.interpolate({
                inputRange: [...MENU_FADE_RANGE],
                outputRange: [0, 1],
                extrapolate: "clamp",
              }),
            },
          ]}
        >
          {!morph ? (
            supportsGlass ? (
              <GlassView glassEffectStyle="regular" colorScheme={scheme} style={[StyleSheet.absoluteFill, styles.menuFace]} />
            ) : (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  styles.menuFace,
                  { backgroundColor: colors.surfaceElevated, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
                ]}
              />
            )
          ) : null}
          <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.menuList}>
            {items.map((item) => {
              if ("divider" in item) return <View key={item.key} style={[styles.divider, { backgroundColor: colors.hairline }]} />;
              const tint = item.destructive ? colors.destructive : colors.foreground;
              return (
                <Pressable
                  key={item.key}
                  ref={item.checked ? selected : undefined}
                  accessibilityRole="menuitem"
                  accessibilityLabel={item.title}
                  accessibilityState={{ selected: !!item.checked, disabled: !!item.disabled }}
                  disabled={item.disabled}
                  onPress={() => dismiss(item.onPress)}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceMuted }, item.disabled && styles.dimmed]}
                >
                  {item.icon ? <Icon name={item.icon} size={18} color={tint} /> : null}
                  <Text variant="bodyStrong" numberOfLines={2} style={[styles.itemText, { color: tint }]}>
                    {item.title}
                  </Text>
                  {item.checked ? <Icon name="tick-02" size={18} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  capsule: { borderRadius: 999 },
  pill: { alignSelf: "flex-start", maxWidth: "100%" },
  pressed: { opacity: 0.7 },
  hidden: { opacity: 0 },
  pillFace: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    overflow: "hidden",
  },
  pillText: { flexShrink: 1 },
  down: { transform: [{ rotate: "90deg" }] },
  menu: { position: "absolute", borderRadius: RADIUS, overflow: "hidden" },
  menuFace: { borderRadius: RADIUS },
  replica: { position: "absolute" },
  scroll: { flexShrink: 1 },
  menuList: { paddingVertical: 5 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, paddingHorizontal: 16, paddingVertical: 7 },
  itemText: { flex: 1 },
  dimmed: { opacity: 0.4 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 5 },
});
