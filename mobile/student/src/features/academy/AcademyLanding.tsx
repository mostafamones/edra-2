import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { AcademiesService, AcademyDetail } from "../../api/academies.ts";
import type { AccountScope } from "../../core/scope.ts";
import {
  ArtworkBanner,
  Button,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  SPACING,
  Sheet,
  SkeletonBlock,
  Text,
  useTheme,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { EmptyLanding, JoinChoices } from "../joining/JoiningScreens.tsx";
import { academicYear } from "../joining/messages.ts";
import { AcademyLandingModel } from "./academyLanding.ts";
import { accessMessage } from "./messages.ts";
import { Reveal } from "./Reveal.tsx";

export type AcademyHostProps = {
  service: AcademiesService;
  scope: AccountScope;
  /** The academy just joined or last chosen in this session. */
  preferredId: string | null;
  onSelect: (academyId: string) => void;
  /** Stage the sections in after the welcome (never with reduced motion). */
  entrance: boolean;
  onScan: () => void;
  onPaste: () => void;
  onSignOut: () => void;
  /** An intake outcome (invalid or unkeepable link) to show beside the join actions. */
  notice?: string | null;
  footer?: ReactNode;
};

/**
 * The selected academy for a connected account: the academy selector, the academy's artwork, year, access
 * state and current-year record, joining another academy and sign-out. A minimal landing: Phase 3 Home adds
 * its content and tabs through the same stages (`motion.ts`). With no connected academy it is the empty landing.
 */
export function AcademyHost({ service, scope, preferredId, onSelect, entrance, onScan, onPaste, onSignOut, notice, footer }: AcademyHostProps) {
  const [model] = useState(() => new AcademyLandingModel({ service, scope, preferredId, onSelect }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  const state = useModel(model);
  const [animateDetails, setAnimateDetails] = useState(entrance);
  const retry = () => {
    setAnimateDetails(false);
    model.retry();
  };
  const [choosing, setChoosing] = useState(false);
  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : null);

  if (state.phase === "empty") return <EmptyLanding onScan={onScan} onPaste={onPaste} onSignOut={onSignOut} notice={notice} footer={footer} />;

  const selected = state.selected;
  const detail = state.detail;
  const academyName = selected?.name ?? null;
  return (
    <LandingFrame
      header={
        <Reveal stage="header" enabled={entrance} style={styles.header}>
          {academyName && state.academies.length > 1 ? (
            <AcademySelector name={academyName} onPress={() => setChoosing(true)} />
          ) : (
            <Text variant="title" numberOfLines={1} style={styles.headerTitle} accessibilityRole="header">
              {academyName ?? "Edra"}
            </Text>
          )}
          <Button label="Sign out" variant="ghost" size="sm" onPress={onSignOut} />
        </Reveal>
      }
      footer={footer}
    >
      {state.phase === "loading" ? <LandingSkeleton /> : null}
      {state.phase === "failed" || state.phase === "blocked" ? (
        <InlineFeedback
          tone={state.phase === "blocked" ? "warning" : "danger"}
          title={state.error ?? ""}
          actionLabel={state.phase === "failed" ? "Try again" : undefined}
          onAction={state.phase === "failed" ? retry : undefined}
        />
      ) : null}
      {state.phase === "ready" ? (
        detail.status === "ready" ? (
          <AcademyOverview detail={detail.detail} entrance={animateDetails} />
        ) : detail.status === "failed" ? (
          <InlineFeedback tone="danger" title={detail.message} actionLabel="Try again" onAction={retry} />
        ) : (
          <LandingSkeleton />
        )
      ) : null}
      {state.phase !== "blocked" ? (
        <Reveal stage="records" enabled={entrance} style={styles.join}>
          <Text variant="section" accessibilityRole="header">
            Join another academy
          </Text>
          {notice ? <InlineFeedback tone="danger" title={notice} /> : null}
          <JoinChoices onScan={onScan} onPaste={onPaste} />
        </Reveal>
      ) : null}
      <Sheet visible={choosing} title="Academies" onClose={() => setChoosing(false)} scrollable>
        <View style={styles.sheetRows}>
          {state.academies.map((academy, index) => (
            <ListRow
              key={academy.id}
              title={academy.name}
              leadingIcon="school-01"
              trailing={academy.id === state.selectedId ? <SelectedMark /> : undefined}
              accessibilityLabel={academy.id === state.selectedId ? `${academy.name}, selected` : academy.name}
              showDivider={index < state.academies.length - 1}
              onPress={() => {
                setChoosing(false);
                setAnimateDetails(false);
                model.select(academy.id);
              }}
            />
          ))}
        </View>
      </Sheet>
    </LandingFrame>
  );
}

function SelectedMark() {
  const { colors } = useTheme();
  return <Icon name="tick-02" size={20} color={colors.primary} />;
}

function AcademySelector({ name, onPress }: { name: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}, change academy`}
      hitSlop={4}
      style={({ pressed }) => [styles.selector, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Text variant="title" numberOfLines={1} style={styles.selectorName}>
        {name}
      </Text>
      <Icon name="arrow-down-01" size={20} color={colors.mutedForeground} />
    </Pressable>
  );
}

function LandingFrame({ header, children, footer }: { header: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + SPACING.sm, paddingBottom: insets.bottom + SPACING.xl }]}
        contentInsetAdjustmentBehavior="never"
      >
        {header}
        {children}
        {footer}
      </ScrollView>
    </View>
  );
}

/** Layout-matched placeholders: the banner and the record rows. */
function LandingSkeleton() {
  return (
    <View style={styles.overview} accessible accessibilityLabel="Loading academy">
      <SkeletonBlock height={160} width="100%" />
      <SkeletonBlock height={18} width="60%" />
      <SkeletonBlock height={18} width="45%" />
    </View>
  );
}

function AcademyOverview({ detail, entrance }: { detail: AcademyDetail; entrance: boolean }) {
  const access = accessMessage(detail.access);
  const record = detail.record;
  const rows: [string, string][] = [];
  if (record) {
    rows.push(["Name", record.fullName]);
    if (record.levelName) rows.push(["Level", record.levelName]);
    if (record.trackName) rows.push(["Track", record.trackName]);
    if (record.groupName) rows.push(["Group", record.groupName]);
  }
  return (
    <View style={styles.overview}>
      <Reveal stage="greeting" enabled={entrance}>
        {detail.startYear ? (
          <Text variant="bodyMedium" tone="muted">
            {academicYear(detail.startYear)}
          </Text>
        ) : null}
      </Reveal>
      <Reveal stage="hero" enabled={entrance}>
        <ArtworkBanner artwork={detail.academy.icon} variant="banner" minHeight={160} accessibilityLabel="">
          <Text variant="section" tone="onBanner" numberOfLines={3}>
            {detail.academy.name}
          </Text>
        </ArtworkBanner>
      </Reveal>
      <Reveal stage="daily" enabled={entrance} style={styles.overview}>
        {access ? <InlineFeedback tone={access.tone} title={access.title} /> : null}
        {rows.length ? (
          <View style={styles.rows}>
            <Hairline />
            {rows.map(([title, value], index) => (
              <ListRow key={title} title={title} trailingTitle={value} showDivider={index < rows.length - 1} />
            ))}
            <Hairline />
          </View>
        ) : null}
      </Reveal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: LAYOUT.screenInset + SPACING.xs, gap: SPACING.lg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACING.sm, minHeight: LAYOUT.minTapTarget },
  headerTitle: { flexShrink: 1 },
  selector: { flexDirection: "row", alignItems: "center", gap: SPACING.xxs, flexShrink: 1, minHeight: LAYOUT.minTapTarget },
  selectorName: { flexShrink: 1 },
  overview: { gap: SPACING.md },
  rows: { marginHorizontal: -(LAYOUT.screenInset + SPACING.xs) },
  join: { gap: SPACING.sm, marginTop: "auto" },
  sheetRows: { paddingBottom: SPACING.md },
});
