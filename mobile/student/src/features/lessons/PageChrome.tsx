import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState, type ReactNode, type Ref } from "react";
import { Platform, RefreshControl, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";

import { Button, InlineFeedback, SPACING, SkeletonBlock, useTheme } from "../../design/index.ts";
import { useAnnounce } from "../registration/hooks.ts";
import { HOME_INSET } from "../home/HomeChrome.tsx";
import { StatusLine } from "./LibraryScreen.tsx";
import { PAGE_MESSAGES } from "./messages.ts";
import { unavailableStatus, type PagePhase, type UnavailableReason } from "./pageModels.ts";

/**
 * A page pushed in the Lessons stack: below the native header (title and Back) and above the tab bar, with
 * native pull to refresh while the page is shown.
 */
export function PageFrame({
  children,
  footer,
  refreshing,
  onRefresh,
  customHeader = false,
  scrollRef,
  onScroll,
  onContentSizeChange,
  onViewportHeight,
}: {
  children: ReactNode;
  footer?: ReactNode;
  refreshing: boolean;
  onRefresh?: () => void;
  customHeader?: boolean;
  scrollRef?: Ref<ScrollViewInstance>;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onContentSizeChange?: (width: number, height: number) => void;
  onViewportHeight?: (height: number) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [contentHeight, setContentHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const bottomInset = (Platform.OS === "android" ? 0 : Math.max(insets.bottom, 84)) + SPACING.xs;
  // With a native header and `contentInsetAdjustmentBehavior="automatic"`, iOS subtracts the header height from the visible scroll region.
  const topInset = customHeader ? 0 : insets.top + 44;
  const availableHeight = viewportHeight > 0 ? Math.max(0, viewportHeight - topInset - bottomInset) : 0;
  const minFooterGap = SPACING.lg;
  const baseNeeded = SPACING.sm + contentHeight + minFooterGap + footerHeight;
  const overflows = availableHeight > 0 && contentHeight > 0 ? baseNeeded > availableHeight + 4 : false;
  const spacerHeight =
    footer && availableHeight > 0 && contentHeight > 0
      ? Math.max(minFooterGap, Math.floor(availableHeight - SPACING.sm - contentHeight - footerHeight))
      : minFooterGap;
  const scroll = (
    <ScrollView
      ref={scrollRef}
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior={customHeader ? "never" : "automatic"}
      automaticallyAdjustContentInsets={false}
      alwaysBounceVertical={false}
      bounces={overflows}
      scrollEnabled={overflows}
      contentContainerStyle={[
        styles.content,
        footer ? styles.contentNoGap : null,
        { paddingBottom: bottomInset },
        customHeader && { paddingTop: insets.top + SPACING.xs },
      ]}
      onScroll={onScroll}
      scrollEventThrottle={100}
      onContentSizeChange={(width, height) => {
        if (!footer) setContentHeight(height);
        onContentSizeChange?.(width, height);
      }}
      onLayout={(event) => {
        const { height } = event.nativeEvent.layout;
        setViewportHeight((prev) => (Math.abs(prev - height) < 1 ? prev : height));
        onViewportHeight?.(height);
      }}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedForeground} colors={[colors.primary]} progressBackgroundColor={colors.surfaceElevated} />
        ) : undefined
      }
    >
      {footer ? (
        <>
          <View
            onLayout={(event) => {
              const next = event.nativeEvent.layout.height;
              setContentHeight((prev) => (Math.abs(prev - next) < 1 ? prev : next));
            }}
            style={styles.body}
          >
            {children}
          </View>
          <View style={{ height: spacerHeight }} />
          <View
            onLayout={(event) => {
              const next = event.nativeEvent.layout.height;
              setFooterHeight((prev) => (Math.abs(prev - next) < 1 ? prev : next));
            }}
            style={styles.inlineFooter}
          >
            {footer}
          </View>
        </>
      ) : (
        children
      )}
    </ScrollView>
  );
  return scroll;
}

type GateState = Readonly<{ phase: PagePhase; error: string | null; reason: UnavailableReason | null; refreshError: string | null }>;

/**
 * Every page state other than `ready`: the skeleton, an initial failure with Try again, a missing page or a
 * lost academy with Back, the academy's learning state with Back, or a staff account with Sign out. Nothing
 * protected is shown in any of them. Returns `null` when the page is ready.
 */
export function PageGate({
  state,
  academyName,
  missingTitle,
  skeleton,
  onRetry,
  onBack,
  onSignOut,
}: {
  state: GateState;
  academyName: string;
  missingTitle: string;
  skeleton: ReactNode;
  onRetry: () => void;
  onBack: () => void;
  onSignOut: () => void;
}) {
  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : state.refreshError);
  switch (state.phase) {
    case "ready":
      return null;
    case "loading":
      return <>{skeleton}</>;
    case "failed":
      return <InlineFeedback tone="danger" title={state.error ?? missingTitle} actionLabel={PAGE_MESSAGES.retry} onAction={onRetry} />;
    case "blocked":
      return <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={onSignOut} />;
    case "missing":
      return (
        <View style={styles.gate}>
          <StatusLine icon="information-circle" tone="info" title={state.error ?? missingTitle} />
          <Button label={PAGE_MESSAGES.back} variant="secondary" leadingIcon="chevron-left" onPress={onBack} />
        </View>
      );
    case "unavailable": {
      const status = unavailableStatus(state.reason ?? "unavailable", academyName);
      return (
        <View style={styles.gate}>
          <StatusLine icon={status.tone === "danger" ? "lock-password" : "information-circle"} tone={status.tone} title={status.title} message={status.message} />
          <Button label={PAGE_MESSAGES.back} variant="secondary" leadingIcon="chevron-left" onPress={onBack} />
        </View>
      );
    }
  }
}

/** A banner and `rows` list rows, matching the page's layout. */
export function PageSkeleton({ label, rows }: { label: string; rows: number }) {
  return (
    <View style={styles.skeleton} accessible accessibilityLabel={label}>
      <SkeletonBlock height={132} width="100%" />
      {Array.from({ length: rows }, (_, row) => (
        <View key={row} style={styles.skeletonRow}>
          <SkeletonBlock height={16} width="62%" />
          <SkeletonBlock height={12} width={48} />
        </View>
      ))}
    </View>
  );
}

export const PAGE_INSET = HOME_INSET;

const styles = StyleSheet.create({
  content: { paddingHorizontal: PAGE_INSET, paddingTop: SPACING.sm, gap: SPACING.lg },
  contentNoGap: { gap: 0 },
  body: { gap: SPACING.lg },
  inlineFooter: { marginHorizontal: -PAGE_INSET },
  gate: { gap: SPACING.md, alignItems: "flex-start" },
  skeleton: { gap: SPACING.lg },
  skeletonRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 32 },
});
