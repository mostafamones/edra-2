import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FONTS } from "../design/fonts";
import { BottomBarBlur, StatusBarBlur } from "../platform/chrome/StatusBarBlur";
import { useChromeColors } from "./colors";
import { useMoreMenuOpen } from "./navState";

/** WhatsApp-style top bar: picture on the leading edge, actions on the trailing edge, small title in between. */
export const BAR_HEIGHT = 52;
/** Diameter of the bar's glass buttons and picture. */
export const BAR_BUTTON = 40;

type SlotKind = "title" | "controls";
type Slot = { id: string; kind: SlotKind; node: ReactNode; claim: () => () => void };

const SlotsContext = createContext<readonly Slot[]>([]);

type PageScroll = { scrollY: Animated.Value; setTitleEnd: (y: number) => void };

/**
 * iOS: page scroll views always inset by the safe area (`contentInsetAdjustmentBehavior="always"`), and `PageTop`
 * drops it from the scrolling title. Once the native status blur registers a scroll view as its top edge element,
 * iOS insets it by the safe area even with `never` (measured on device: an explicit 59pt inset settled at -118), and
 * whether it registers depends on mount order. `always` gives the same inset either way.
 */
function useTopInset() {
  const { top } = useSafeAreaInsets();
  return Platform.OS === "ios" ? top : 0;
}
const ScrollContext = createContext<PageScroll | null>(null);

/**
 * Offers a page's title or top controls to the first `PageTop` inside its scroll view, so they scroll with the content.
 * While no `PageTop` claims the slot (loading, error and other screens without a scroll view) the node renders here,
 * fixed above `children`, exactly as a plain header would. Claims happen in a layout effect, so the swap never paints.
 */
export function PageSlot({ kind, node, children }: { kind: SlotKind; node: ReactNode; children: ReactNode }) {
  const parent = useContext(SlotsContext);
  const id = useId();
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims((count) => count + 1);
    return () => setClaims((count) => count - 1);
  }, []);
  const present = !!node;
  const slots = useMemo(() => (present ? [...parent, { id, kind, node, claim }] : parent), [parent, present, id, kind, node, claim]);
  return (
    <SlotsContext.Provider value={slots}>
      {present && claims === 0 && node}
      {children}
    </SlotsContext.Provider>
  );
}

/**
 * Scroll handler for a page's scroll view; pass `onScroll` to an `Animated.ScrollView`/`Animated.FlatList`. Inside a
 * `PageFrame` it drives the bar's small title; elsewhere it tracks a local value.
 */
export function usePageScroll(listener?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void) {
  const frame = useContext(ScrollContext);
  const local = useRef(new Animated.Value(0)).current;
  const scrollY = frame?.scrollY ?? local;
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const latest = useRef(listener);
  latest.current = listener;
  // `always` adds the bottom safe area too, but pages already pad their content by `useBottomInset()` (safe area plus
  // the floating navigation). The negative content inset cancels the automatic half, so a page that fits doesn't scroll.
  const inset = useMemo(() => (top > 0
    ? { contentInsetAdjustmentBehavior: "always" as const, contentOffset: { x: 0, y: -top }, automaticallyAdjustsScrollIndicatorInsets: true, contentInset: { top: 0, left: 0, right: 0, bottom: -bottom } }
    : {}), [top, bottom]);
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
      listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        latest.current?.(event)
      },
    }),
    [scrollY],
  );
  /** Spread `inset` on the page's scroll view along with `onScroll`. */
  return { scrollY, onScroll, scrollEventThrottle: 16, inset } as const;
}

/**
 * First element of a page's scroll content: the claimed large title, then the claimed controls and `children`, all
 * scrolling away under the page's top bar (nothing pins). `inset` cancels the scroll content's horizontal padding and
 * `offsetTop` its top padding, so the title spans the full width from the top of the screen.
 */
export function PageTop({ inset = 0, offsetTop = 0, style, children }: {
  inset?: number;
  offsetTop?: number;
  /** Layout of the controls under the title (gap, padding). */
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const slots = useContext(SlotsContext);
  const frame = useContext(ScrollContext);
  const latest = useRef(slots);
  latest.current = slots;
  const key = slots.map((slot) => slot.id).join("|");
  useLayoutEffect(() => {
    const releases = latest.current.map((slot) => slot.claim());
    return () => releases.forEach((release) => release());
  }, [key]); // Only a different set of slots re-claims; node updates alone don't.
  const top = useTopInset();
  // A newly shown list starts at the top (offset by the inset), so the bar's small title starts hidden.
  useEffect(() => frame?.scrollY.setValue(-top), [frame, top]);
  const [ownY, setOwnY] = useState(0);
  const [titleBottom, setTitleBottom] = useState<number>();
  useEffect(() => {
    if (titleBottom !== undefined) frame?.setTitleEnd(ownY + titleBottom);
  }, [frame, ownY, titleBottom]);
  const titles = slots.filter((slot) => slot.kind === "title");
  const controls = slots.filter((slot) => slot.kind === "controls");
  const hasControls = controls.length > 0 || !!children;
  return (
    <View onLayout={(event) => setOwnY(event.nativeEvent.layout.y)} style={{ marginHorizontal: -inset, marginTop: -offsetTop }}>
      {titles.length > 0 && (
        <View onLayout={(event) => setTitleBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)} style={{ marginTop: -top }}>
          {titles.map((slot) => <View key={slot.id}>{slot.node}</View>)}
        </View>
      )}
      {hasControls && (
        <View style={[{ paddingHorizontal: inset }, style]}>
          {controls.map((slot) => <View key={slot.id} style={{ marginHorizontal: -inset }}>{slot.node}</View>)}
          {children}
        </View>
      )}
    </View>
  );
}

/**
 * A bar's small title that appears once the page's large title has scrolled under the bar: past `at` (a content offset)
 * it fades in over a short time instead of tracking each scrolled point, and fades out when scrolled back. A few points of
 * slack keep it from flickering at the edge. Returns the opacity to put on the title.
 */
export function useScrollTitle(scrollY: Animated.Value, at: number | undefined) {
  const opacity = useRef(new Animated.Value(0)).current;
  const shown = useRef(false);
  useEffect(() => {
    if (at === undefined) return;
    const id = scrollY.addListener(({ value }) => {
      const next = shown.current ? value > at - 6 : value > at;
      if (next === shown.current) return;
      shown.current = next;
      Animated.timing(opacity, {
        toValue: next ? 1 : 0,
        duration: next ? 220 : 160,
        easing: next ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start();
    });
    return () => scrollY.removeListener(id);
  }, [scrollY, at, opacity]);
  return opacity;
}

/**
 * A main page: a fixed top bar (`leading` picture, `trailing` actions) over the page, whose large `header` scrolls with
 * the content. Once the large title has passed under the bar, a small centered `title` fades into the bar.
 */
export function PageFrame({ title, header, leading, trailing, children }: {
  title: string;
  /** The large title, claimed by the page's scroll view; absent while there is no academy. */
  header: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const moreOpen = useMoreMenuOpen();
  const colors = useChromeColors();
  const scrollY = useRef(new Animated.Value(0)).current;
  const [titleEnd, setTitleEnd] = useState<number>();
  const scroll = useMemo(() => ({ scrollY, setTitleEnd }), [scrollY]);
  // The small title appears only once the large one is well under the bar.
  const hidden = titleEnd === undefined ? undefined : titleEnd - top - BAR_HEIGHT;
  const compact = useScrollTitle(scrollY, hidden === undefined ? undefined : hidden + 18);
  return (
    <View style={styles.fill}>
      <ScrollContext.Provider value={scroll}>
        <PageSlot kind="title" node={header}>{children}</PageSlot>
      </ScrollContext.Provider>
      <StatusBarBlur extra={BAR_HEIGHT} />
      {/* Soft edge under the floating navigation bar, a little taller while its More menu is open. */}
      <BottomBarBlur height={bottom + (moreOpen ? 88 : 40)} />
      <View pointerEvents="box-none" style={[styles.bar, { paddingTop: top, height: top + BAR_HEIGHT }]}>
        <View style={styles.side}>{leading}</View>
        <Animated.View pointerEvents="none" style={[styles.compact, { top, opacity: compact }]}>
          <Text numberOfLines={1} style={[styles.compactText, { color: colors.label }]}>{title}</Text>
        </Animated.View>
        <View style={[styles.side, styles.trailing]}>{trailing}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 21, flexDirection: "row", alignItems: "center", paddingHorizontal: 20 },
  side: { flexDirection: "row", alignItems: "center", gap: 10, zIndex: 1 },
  trailing: { marginStart: "auto" },
  compact: { position: "absolute", left: 116, right: 116, height: BAR_HEIGHT, alignItems: "center", justifyContent: "center" },
  compactText: { fontFamily: FONTS.pageTitle, fontSize: 17, includeFontPadding: false },
});
