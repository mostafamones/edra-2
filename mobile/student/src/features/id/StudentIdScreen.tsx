import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type ScrollViewInstance,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { StudentId, StudentIdsService } from "../../api/studentIds.ts";
import type { AccountScope } from "../../core/scope.ts";
import {
  ArtworkBanner,
  EmptyState,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  RADII,
  SPACING,
  Sheet,
  SkeletonBlock,
  Text,
  useTheme,
  type IconName,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { accessStatus } from "../academy/messages.ts";
import { initials } from "../home/selection.ts";
import { StudentIdModel } from "./idModel.ts";
import { ID_MESSAGES, cardHeaderLabel, cardYear, detailRows } from "./messages.ts";
import { QrCode } from "./QrCode.tsx";

const INSET = SPACING.lg;
const CARD_QR_MAX = 220;

export type StudentIdHostProps = {
  service: StudentIdsService;
  scope: AccountScope;
  /** The academy selected on Home, or `null` (All academies) for the first available ID. */
  academyId: string | null;
  onSignOut: () => void;
  footer?: ReactNode;
};

/** One `StudentIdModel` per visit and account: nothing carries over to the next opening or account. */
export function StudentIdHost({ service, scope, academyId, onSignOut, footer }: StudentIdHostProps) {
  const [model] = useState(() => new StudentIdModel({ service, scope, academyId }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  return <StudentIdView model={model} onSignOut={onSignOut} footer={footer} />;
}

/**
 * The student's academy IDs: tabs (and swipe) between academies, the card with artwork, year, record name
 * and school level beneath it, the QR and readable code, and Academy details. Tapping the QR enlarges it;
 * closing returns to the same ID. An ID without a code shows neither QR nor code.
 */
export function StudentIdView({ model, onSignOut, footer }: { model: StudentIdModel; onSignOut: () => void; footer?: ReactNode }) {
  const state = useModel(model);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [enlarged, setEnlarged] = useState<StudentId | null>(null);
  const [details, setDetails] = useState<StudentId | null>(null);
  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : null);
  const current = state.current;
  const shownId = current?.academy.id ?? null;
  // Switching academies, a reload or an ended account closes the enlarged QR and Academy details.
  useEffect(() => {
    setEnlarged(null);
    setDetails(null);
  }, [shownId]);
  const shownEnlarged = enlarged && current && enlarged.academy.id === current.academy.id ? current : null;
  const shownDetails = details && current && details.academy.id === current.academy.id ? current : null;

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + SPACING.xl }]}
      >
        {state.phase === "loading" ? <CardSkeleton /> : null}
        {state.phase === "failed" ? (
          <View style={styles.inset}>
            <InlineFeedback tone="danger" title={state.error ?? ID_MESSAGES.loadFailed} actionLabel="Try again" onAction={() => model.retry()} />
          </View>
        ) : null}
        {state.phase === "blocked" ? (
          <View style={styles.inset}>
            <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={onSignOut} />
          </View>
        ) : null}
        {state.phase === "empty" ? <EmptyState icon="qr-code" title={ID_MESSAGES.empty} actionLabel="Try again" onAction={() => model.retry()} /> : null}
        {state.phase === "ready" ? (
          <>
            {state.ids.length > 1 ? <AcademyTabs ids={state.ids} index={state.index} onSelect={(index) => model.show(index)} /> : null}
            <Pager ids={state.ids} index={state.index} onSettle={(index) => model.show(index)} onEnlarge={setEnlarged} onDetails={setDetails} />
          </>
        ) : null}
        {footer}
      </ScrollView>
      <EnlargedQr id={shownEnlarged} onClose={() => setEnlarged(null)} />
      <Sheet visible={shownDetails !== null} title={ID_MESSAGES.academyDetails} onClose={() => setDetails(null)}>
        {shownDetails ? <DetailRows id={shownDetails} /> : null}
      </Sheet>
    </View>
  );
}

/** One tab per academy. Screen readers get a tab list with the selected state. */
function AcademyTabs({ ids, index, onSelect }: { ids: readonly StudentId[]; index: number; onSelect: (index: number) => void }) {
  const { colors } = useTheme();
  const strip = useRef<ScrollViewInstance>(null);
  const [viewport, setViewport] = useState(0);
  const [tabs, setTabs] = useState<Record<number, { x: number; width: number }>>({});
  const selectedTab = tabs[index];
  useEffect(() => {
    if (!selectedTab || !viewport) return;
    const center = INSET + selectedTab.x + selectedTab.width / 2;
    strip.current?.scrollTo({ x: Math.max(0, center - viewport / 2), animated: false });
  }, [selectedTab, viewport]);
  return (
    <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContent}
      onLayout={(event) => setViewport(event.nativeEvent.layout.width)} accessibilityRole="tablist">
      <View style={[styles.tabs, { backgroundColor: colors.surfaceMuted }]}>
        {ids.map((id, position) => {
          const selected = position === index;
          return (
            <Pressable
              key={id.academy.id}
              onLayout={({ nativeEvent: { layout } }) => setTabs((previous) => ({ ...previous, [position]: layout }))}
              onPress={() => onSelect(position)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={id.academy.name}
              style={({ pressed }) => [styles.tab, selected ? { backgroundColor: colors.background } : null, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text variant="label" tone={selected ? "default" : "muted"} numberOfLines={1}>
                {id.academy.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** Horizontal paging between academies; settles the shown ID after a swipe and follows tab choices. */
function Pager({
  ids,
  index,
  onSettle,
  onEnlarge,
  onDetails,
}: {
  ids: readonly StudentId[];
  index: number;
  onSettle: (index: number) => void;
  onEnlarge: (id: StudentId) => void;
  onDetails: (id: StudentId) => void;
}) {
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollViewInstance>(null);
  const [initial] = useState(index);
  const placedWidth = useRef(0);
  useEffect(() => {
    if (width > 0 && placedWidth.current === width) pager.current?.scrollTo({ x: index * width, animated: true });
  }, [index, width]);
  // Android may clamp a jump to zero until the pages have been measured.
  const place = (contentWidth: number) => {
    if (width <= 0 || Math.abs(contentWidth - width * ids.length) > 1) return;
    placedWidth.current = width;
    pager.current?.scrollTo({ x: index * width, animated: false });
  };
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0 || placedWidth.current !== width) return;
    const page = Math.round(event.nativeEvent.contentOffset.x / width);
    onSettle(Math.min(Math.max(page, 0), ids.length - 1));
  };
  return (
    <ScrollView
      ref={pager}
      horizontal
      pagingEnabled
      scrollEnabled={ids.length > 1}
      showsHorizontalScrollIndicator={false}
      contentOffset={{ x: initial * width, y: 0 }}
      onContentSizeChange={place}
      onMomentumScrollEnd={settle}
      // Paging stays left-to-right so page N always sits at N × width.
      style={styles.ltr}
    >
      {ids.map((id, position) => {
        const shown = position === index;
        return (
          <View
            key={id.academy.id}
            style={[{ width }, styles.page]}
            // Only the shown ID is read; the tabs switch academies for screen readers.
            importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
            accessibilityElementsHidden={!shown}
          >
            <IdCard id={id} onEnlarge={() => onEnlarge(id)} />
            <View style={styles.below}>
              <AccessLine id={id} />
              <ListRow
                title={ID_MESSAGES.academyDetails}
                showChevron
                showDivider={false}
                onPress={() => onDetails(id)}
                accessibilityLabel={`${ID_MESSAGES.academyDetails}, ${id.academy.name}`}
              />
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

/** The card face: artwork with academy name and year, the record name with the level beneath, the QR and code. */
function IdCard({ id, onEnlarge }: { id: StudentId; onEnlarge: () => void }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const year = cardYear(id);
  const letters = initials(id.record.fullName);
  const qrSize = Math.min(CARD_QR_MAX, width - INSET * 2 - SPACING.xxl * 2);
  return (
    <View style={[styles.card, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
      <ArtworkBanner artwork={id.academy.bannerArtwork} color={id.academy.bannerColor} variant="banner" minHeight={128} style={styles.cardBanner}>
        <View accessible accessibilityRole="header" accessibilityLabel={cardHeaderLabel(id)} style={styles.bannerText}>
          <Text variant="title" tone="onBanner" numberOfLines={3}>
            {id.academy.name}
          </Text>
          {year ? (
            <Text variant="caption" tone="onBanner">
              {year}
            </Text>
          ) : null}
        </View>
      </ArtworkBanner>
      <View style={styles.person} accessible accessibilityLabel={[id.record.fullName, id.record.levelName].filter(Boolean).join(", ")}>
        <View style={[styles.avatar, { backgroundColor: colors.primaryTint }]}>
          {letters ? (
            <Text variant="label" style={{ color: colors.primaryTintForeground }} maxFontSizeMultiplier={1.4}>
              {letters}
            </Text>
          ) : (
            <Icon name="user-circle" size={24} color={colors.primaryTintForeground} />
          )}
        </View>
        <View style={styles.personText}>
          <Text variant="cardTitle" style={styles.natural}>
            {id.record.fullName}
          </Text>
          {id.record.levelName ? (
            <Text variant="body" tone="muted">
              {id.record.levelName}
            </Text>
          ) : null}
        </View>
      </View>
      {id.qrPayload && id.studentCode ? (
        <>
          <Hairline />
          <View style={styles.codeBlock}>
            <Pressable
              onPress={onEnlarge}
              accessibilityRole="button"
              accessibilityLabel={ID_MESSAGES.enlarge}
              style={({ pressed }) => [styles.qrFrame, { opacity: pressed ? 0.85 : 1 }]}
            >
              <QrCode payload={id.qrPayload} size={qrSize} />
            </Pressable>
            <View accessible accessibilityLabel={`${ID_MESSAGES.studentCode}, ${spell(id.studentCode)}`} style={styles.codeText}>
              <Text variant="caption" tone="muted">
                {ID_MESSAGES.studentCode}
              </Text>
              <Text variant="title" style={styles.code} selectable={false}>
                {id.studentCode}
              </Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** Spell the code character by character for screen readers ("S, dash, 1, 0, 4"). */
function spell(code: string): string {
  return [...code].map((character) => (character === "-" ? "dash" : character)).join(", ");
}

/** Access status beneath the card, with icon and text (never colour alone). The ID stays during suspension. */
function AccessLine({ id }: { id: StudentId }) {
  const { colors } = useTheme();
  if (id.access === "active") return null;
  const suspended = id.access === "suspended";
  const palette = colors.status[suspended ? "danger" : "info"];
  const icon: IconName = suspended ? "lock-password" : "calendar-03";
  const title = suspended ? ID_MESSAGES.suspended : ID_MESSAGES.notStarted;
  const guidance = accessStatus(id.access, id.academy.name)?.message;
  return (
    <View style={styles.status} accessible accessibilityLabel={guidance ? `${title}. ${guidance}` : title}>
      <View style={[styles.statusIcon, { backgroundColor: palette.background }]}>
        <Icon name={icon} size={18} color={palette.foreground} />
      </View>
      <View style={styles.statusText}>
        <Text variant="bodyStrong">{title}</Text>
        {guidance ? <Text variant="body">{guidance}</Text> : null}
      </View>
    </View>
  );
}

function DetailRows({ id }: { id: StudentId }) {
  const rows = detailRows(id);
  return (
    <View>
      <Text variant="section" style={styles.detailsTitle}>
        {id.academy.name}
      </Text>
      {rows.map(([title, value], position) => (
        <ListRow key={title} title={title} trailingTitle={value} showDivider={position < rows.length - 1} />
      ))}
    </View>
  );
}

/**
 * The QR enlarged on white for scanning. Close (button or Android back) returns to the same ID. Kept white
 * in dark appearance so the scanner always sees maximum contrast.
 */
function EnlargedQr({ id, onClose }: { id: StudentId | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const availableHeight = height - insets.top - insets.bottom - SPACING.sm - SPACING.lg - LAYOUT.minTapTarget;
  const size = Math.max(1, Math.min(width - insets.left - insets.right - SPACING.xl * 2, availableHeight - SPACING.lg));
  return (
    <Modal visible={id !== null} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} supportedOrientations={["portrait", "landscape"]}>
      <View style={[styles.enlarged, { paddingLeft: insets.left, paddingRight: insets.right, paddingTop: insets.top + SPACING.sm, paddingBottom: insets.bottom + SPACING.lg }]}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={ID_MESSAGES.close}
          hitSlop={8}
          style={({ pressed }) => [styles.close, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Icon name="cancel-01" size={24} color="#000000" />
        </Pressable>
        {id?.qrPayload && id.studentCode ? (
          <ScrollView contentContainerStyle={styles.enlargedBody}>
            <Text variant="section" style={styles.enlargedText} numberOfLines={2}>
              {id.academy.name}
            </Text>
            <QrCode payload={id.qrPayload} size={size} />
            <View accessible accessibilityLabel={`${ID_MESSAGES.studentCode}, ${spell(id.studentCode)}`} style={styles.codeText}>
              <Text variant="caption" style={styles.enlargedMuted}>
                {ID_MESSAGES.studentCode}
              </Text>
              <Text variant="display" style={[styles.code, styles.enlargedText]}>
                {id.studentCode}
              </Text>
            </View>
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
}

function CardSkeleton() {
  return (
    <View style={[styles.inset, styles.skeleton]} accessible accessibilityLabel="Loading student ID">
      <SkeletonBlock height={40} width="100%" radius={RADII.pill} />
      <SkeletonBlock height={128} width="100%" radius={RADII.lg} />
      <SkeletonBlock height={56} width="70%" />
      <SkeletonBlock height={CARD_QR_MAX} width={CARD_QR_MAX} style={styles.centered} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingTop: SPACING.md, gap: SPACING.md },
  inset: { paddingHorizontal: INSET },
  below: { gap: SPACING.xs },
  ltr: { direction: "ltr" },
  tabsContent: { paddingHorizontal: INSET, flexGrow: 1 },
  tabs: { flexDirection: "row", flexGrow: 1, borderRadius: RADII.pill, padding: SPACING.xxs, gap: SPACING.xxs },
  tab: { flexGrow: 1, minHeight: LAYOUT.minTapTarget, paddingHorizontal: SPACING.md, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  page: { paddingHorizontal: INSET, gap: SPACING.md },
  card: { borderRadius: RADII.xl, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  cardBanner: { borderRadius: 0 },
  bannerText: { gap: SPACING.xxs },
  person: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, padding: SPACING.lg },
  avatar: { width: 48, height: 48, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  personText: { flex: 1, gap: 2 },
  // Arabic and Latin record names keep their natural direction.
  natural: { writingDirection: "auto" },
  codeBlock: { alignItems: "center", gap: SPACING.md, padding: SPACING.xl },
  qrFrame: { borderRadius: RADII.md, overflow: "hidden" },
  codeText: { alignItems: "center", gap: 2 },
  code: { writingDirection: "ltr", letterSpacing: 2, fontVariant: ["tabular-nums"] },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, paddingVertical: SPACING.xs },
  statusIcon: { width: 32, height: 32, borderRadius: RADII.sm, alignItems: "center", justifyContent: "center" },
  statusText: { flex: 1 },
  detailsTitle: { paddingHorizontal: INSET, paddingBottom: SPACING.xs },
  enlarged: { flex: 1, backgroundColor: "#FFFFFF" },
  close: { alignSelf: "flex-end", width: 44, height: 44, marginEnd: SPACING.sm, alignItems: "center", justifyContent: "center" },
  enlargedBody: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: SPACING.lg, paddingHorizontal: SPACING.xl },
  enlargedText: { color: "#000000", textAlign: "center" },
  enlargedMuted: { color: "#525252" },
  skeleton: { gap: SPACING.md },
  centered: { alignSelf: "center" },
});
