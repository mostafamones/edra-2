import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { AcademiesService, AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import type { AccountScope } from "../../core/scope.ts";
import {
  ArtworkBanner,
  Hairline,
  Icon,
  InlineFeedback,
  ListRow,
  RADII,
  SPACING,
  SkeletonBlock,
  Text,
  useTheme,
  type IconName,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { accessStatus, yearSpan } from "../academy/messages.ts";
import { Reveal } from "../academy/Reveal.tsx";
import { EmptyHome } from "./EmptyHome.tsx";
import { AcademiesSheet, AcademySelector, AccountSheet, Greeting, HomeFrame, HomeHeader, HOME_INSET, Wordmark, useStudentSummary } from "./HomeChrome.tsx";
import { HomeModel } from "./homeModel.ts";
import { allowedSections, hasTabs, type HomeContent, type HomeContext, type HomeSeams } from "./seams.ts";
import { accessLabel, academySelection, idTarget, otherAcademies, selectionLabel, type HomeSelection } from "./selection.ts";
import { StudentShell } from "./StudentShell.tsx";

export type HomeHostProps = {
  service: AcademiesService;
  scope: AccountScope;
  /** The academy just joined, or the last choice in this session. */
  preferred: HomeSelection | null;
  onSelect: (selection: HomeSelection) => void;
  /** Stage the sections in after the welcome (never with reduced motion). */
  entrance: boolean;
  onScan: () => void;
  onPaste: () => void;
  onSignOut: () => void;
  /** An intake outcome (invalid or unkeepable link) to show on Home. */
  notice?: string | null;
  /** Later milestones' seams; unbound seams hide their controls. */
  seams?: HomeSeams;
  footer?: ReactNode;
};

/**
 * Home for a connected account inside the native app shell: the academy selector (each academy, All
 * academies with more than one, and joining another), the greeting and date, the selected academy's
 * artwork, access state and current-year record, other academies, and the later sections' seams. With no
 * connected academy it is empty Home without tabs. Owns one `HomeModel` per account mount.
 */
export function HomeHost({ service, scope, preferred, onSelect, entrance, onScan, onPaste, onSignOut, notice, seams = {}, footer }: HomeHostProps) {
  const [model] = useState(() => new HomeModel({ service, scope, preferred, onSelect }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  const state = useModel(model);
  const summary = useStudentSummary(seams.summary, scope, state.refreshCount);
  // Only the first reveal after the welcome animates; switching, retrying or refreshing never replays it.
  const [staged, setStaged] = useState(entrance);
  const unstage = () => setStaged(false);
  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : null);

  if (state.phase === "empty") {
    return <EmptyHome scope={scope} summarySource={seams.summary} onScan={onScan} onPaste={onPaste} onSignOut={onSignOut} notice={notice} footer={footer} />;
  }

  const context: HomeContext | null =
    state.phase === "ready" && state.selection
      ? {
          scope,
          selection: state.selection,
          academies: state.academies,
          detail: state.selection.kind === "academy" && state.detail.status === "ready" ? state.detail.detail : null,
          refreshCount: state.refreshCount,
          shell: {
            select: (selection) => {
              unstage();
              model.select(selection);
            },
            offersAll: model.offersAll,
            preferredName: summary?.preferredName ?? null,
            openScanner: onScan,
            openPaste: onPaste,
            signOut: onSignOut,
          },
        }
      : null;
  const home = (
    <HomeView
      model={model}
      staged={staged}
      unstage={unstage}
      preferredName={summary?.preferredName ?? null}
      hasUnread={summary?.hasUnread ?? null}
      context={context}
      seams={seams}
      onScan={onScan}
      onPaste={onPaste}
      onSignOut={onSignOut}
      notice={notice}
      footer={footer}
      tabbed={hasTabs(seams.tabs) && (state.phase === "loading" || state.phase === "ready")}
    />
  );
  // The tab bar belongs to connected Home (loading or ready); failures, blocked accounts and empty Home have none.
  if (!hasTabs(seams.tabs) || (state.phase !== "loading" && state.phase !== "ready")) return home;
  return <StudentShell home={home} tabs={seams.tabs!} context={context} />;
}

type HomeViewProps = {
  model: HomeModel;
  staged: boolean;
  unstage: () => void;
  preferredName: string | null;
  hasUnread: boolean | null;
  context: HomeContext | null;
  seams: HomeSeams;
  onScan: () => void;
  onPaste: () => void;
  onSignOut: () => void;
  notice?: string | null;
  footer?: ReactNode;
  /** Inside the native tab shell (the tab bar provides the bottom inset). */
  tabbed: boolean;
};

function HomeView({ model, staged, unstage, preferredName, hasUnread, context, seams, onScan, onPaste, onSignOut, notice, footer, tabbed }: HomeViewProps) {
  const state = useModel(model);
  const [choosing, setChoosing] = useState(false);
  const [account, setAccount] = useState(false);
  const label = selectionLabel(state.selection, state.academies);
  const target = state.phase === "ready" ? idTarget(state.selection, state.academies) : null;
  const id = seams.id;
  const select = (selection: HomeSelection) => {
    unstage();
    model.select(selection);
  };
  const retry = () => {
    unstage();
    model.retry();
  };
  const detailError = state.detail.status === "failed" ? state.detail.message : null;
  useAnnounce(detailError ?? state.refreshError ?? notice);

  return (
    <HomeFrame
      tabbed={tabbed}
      refreshing={state.refreshing}
      onRefresh={
        state.phase === "ready"
          ? () => {
              unstage();
              model.refresh();
            }
          : undefined
      }
    >
      <Reveal stage="header" enabled={staged}>
        <HomeHeader
          leading={label && state.phase === "ready" ? <AcademySelector label={label} onPress={() => setChoosing(true)} /> : <Wordmark />}
          onOpenId={id && target ? () => id.open(target.academyId) : undefined}
          preferredName={preferredName}
          onOpenAccount={() => setAccount(true)}
        />
      </Reveal>
      <Reveal stage="greeting" enabled={staged} style={styles.stack}>
        <Greeting preferredName={preferredName} onOpenNotifications={seams.notifications?.open} hasUnread={hasUnread} />
        {notice ? <InlineFeedback tone="danger" title={notice} /> : null}
        {!detailError && state.refreshError ? <InlineFeedback tone="warning" title={state.refreshError} actionLabel="Try again" onAction={() => model.refresh()} /> : null}
      </Reveal>

      {state.phase === "loading" ? <HomeSkeleton /> : null}
      {state.phase === "failed" ? <InlineFeedback tone="danger" title={state.error ?? ""} actionLabel="Try again" onAction={retry} /> : null}
      {state.phase === "blocked" ? <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={onSignOut} /> : null}
      {state.phase === "ready" && context ? (
        context.selection.kind === "all" ? (
          <AllAcademiesHome context={context} content={seams.content} staged={staged} onSelect={select} />
        ) : state.detail.status === "ready" ? (
          <AcademyHome detail={state.detail.detail} context={context} content={seams.content} staged={staged} onSelect={select} />
        ) : state.detail.status === "failed" ? (
          <InlineFeedback tone="danger" title={state.detail.message} actionLabel="Try again" onAction={retry} />
        ) : (
          <HomeSkeleton />
        )
      ) : null}
      {footer}

      <AcademiesSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        academies={state.academies}
        selection={state.selection}
        offersAll={model.offersAll}
        onSelect={select}
        onScan={onScan}
        onPaste={onPaste}
      />
      <AccountSheet visible={account} onClose={() => setAccount(false)} onSignOut={onSignOut} />
    </HomeFrame>
  );
}

/** Layout-matched placeholders: the hero, and two rows each for the daily and records sections. */
function HomeSkeleton() {
  return (
    <View style={styles.stack} accessible accessibilityLabel="Loading Home">
      <SkeletonBlock height={148} width="100%" />
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <SkeletonBlock height={40} width={40} />
          <View style={styles.skeletonText}>
            <SkeletonBlock height={16} width="60%" />
            <SkeletonBlock height={12} width="80%" />
          </View>
        </View>
      ))}
    </View>
  );
}

type SectionProps = { context: HomeContext; content?: HomeContent | null; staged: boolean; onSelect: (selection: HomeSelection) => void };

/** One academy: hero (Continue learning when bound, else the academy banner), access state, record and the later sections. */
function AcademyHome({ detail, context, content, staged, onSelect }: SectionProps & { detail: AcademyDetail }) {
  const allowed = allowedSections(detail);
  const section = (key: keyof HomeContent) => (allowed.has(key) && content?.[key] ? content[key]!(context) : null);
  const status = accessStatus(detail.access, detail.academy.name);
  const learning = section("continueLearning");
  const today = section("today");
  const records = section("records");
  const showRecord = detail.access === "not_started" || (detail.access === "active" && !today);
  const others = otherAcademies(context.selection, context.academies);
  return (
    <>
      <Reveal stage="hero" enabled={staged}>
        {learning ?? <AcademyBanner detail={detail} />}
      </Reveal>
      <Reveal stage="daily" enabled={staged} style={styles.stack}>
        {status ? <StatusLine icon={statusIcon(detail.access)} tone={status.tone} title={status.title} message={status.message} /> : null}
        {showRecord ? <RecordRows detail={detail} /> : null}
        {today}
      </Reveal>
      {records ? (
        <Reveal stage="records" enabled={staged}>
          {records}
        </Reveal>
      ) : null}
      {others.length ? (
        <Reveal stage="navigation" enabled={staged}>
          <AcademyRows title="Other academies" academies={others} onSelect={onSelect} />
        </Reveal>
      ) : null}
    </>
  );
}

/** All academies: the later sections across academies, then each academy to open. */
function AllAcademiesHome({ context, content, staged, onSelect }: SectionProps) {
  const learning = content?.continueLearning?.(context) ?? null;
  const today = content?.today?.(context) ?? null;
  const records = content?.records?.(context) ?? null;
  return (
    <>
      {learning ? (
        <Reveal stage="hero" enabled={staged}>
          {learning}
        </Reveal>
      ) : null}
      {today ? (
        <Reveal stage="daily" enabled={staged}>
          {today}
        </Reveal>
      ) : null}
      {records ? (
        <Reveal stage="records" enabled={staged}>
          {records}
        </Reveal>
      ) : null}
      <Reveal stage="navigation" enabled={staged}>
        <AcademyRows title="Your academies" academies={context.academies} onSelect={onSelect} />
      </Reveal>
    </>
  );
}

function statusIcon(access: AcademyDetail["access"]): IconName {
  return access === "suspended" ? "lock-password" : access === "not_started" ? "calendar-03" : "information-circle";
}

/** The academy artwork with its year, name and the record's school level; "Registered" before teaching starts. */
function AcademyBanner({ detail }: { detail: AcademyDetail }) {
  const { colors } = useTheme();
  const registered = detail.access === "not_started";
  const year = detail.startYear ? yearSpan(detail.startYear) : null;
  const level = detail.record?.levelName ?? null;
  return (
    <ArtworkBanner artwork={detail.academy.icon} variant="banner" minHeight={148} accessibilityLabel="">
      <View style={styles.bannerText}>
        {registered ? (
          <View style={styles.registered}>
            <Icon name="checkmark-circle-02" size={18} color={colors.bannerCtaBackground} />
            <Text variant="label" tone="onBanner">
              Registered
            </Text>
          </View>
        ) : year ? (
          <Text variant="caption" tone="onBanner">
            {year}
          </Text>
        ) : null}
        <Text variant="section" tone="onBanner" numberOfLines={3}>
          {detail.academy.name}
        </Text>
        {registered ? (
          year ? (
            <Text variant="caption" tone="onBanner">
              {year}
            </Text>
          ) : null
        ) : level ? (
          <Text variant="caption" tone="onBanner">
            {level}
          </Text>
        ) : null}
      </View>
    </ArtworkBanner>
  );
}

/** The current-year record's level, track and group, when present. */
function RecordRows({ detail }: { detail: AcademyDetail }) {
  const record = detail.record;
  if (!record) return null;
  const rows: [string, string, IconName][] = [];
  if (record.levelName) rows.push(["Level", record.levelName, "school-01"]);
  if (record.trackName) rows.push(["Track", record.trackName, "book-open-01"]);
  if (record.groupName) rows.push(["Group", record.groupName, "user-circle"]);
  if (!rows.length) return null;
  return (
    <View style={styles.bleed}>
      <Hairline />
      {rows.map(([title, value, icon], index) => (
        <ListRow key={title} title={title} leadingIcon={icon} trailingTitle={value} showDivider={index < rows.length - 1} />
      ))}
      <Hairline />
    </View>
  );
}

/** A status line with its icon and text, never colour alone. */
function StatusLine({ icon, tone, title, message }: { icon: IconName; tone: "info" | "danger"; title: string; message?: string }) {
  const { colors } = useTheme();
  const palette = colors.status[tone];
  return (
    <View style={styles.status} accessible accessibilityRole={tone === "danger" ? "alert" : "summary"} accessibilityLabel={message ? `${title}. ${message}` : title}>
      <View style={[styles.statusIcon, { backgroundColor: palette.background }]}>
        <Icon name={icon} size={20} color={palette.foreground} />
      </View>
      <View style={styles.statusText}>
        <Text variant="bodyStrong">{title}</Text>
        {message ? (
          <Text variant="body" tone="muted">
            {message}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function AcademyRows({ title, academies, onSelect }: { title: string; academies: readonly ConnectedAcademy[]; onSelect: (selection: HomeSelection) => void }) {
  return (
    <View style={styles.stack}>
      <Text variant="section" accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.bleed}>
        <Hairline />
        {academies.map((academy, index) => (
          <ListRow
            key={academy.id}
            title={academy.name}
            subtitle={accessLabel(academy.access) ?? undefined}
            leadingIcon="school-01"
            showChevron
            showDivider={index < academies.length - 1}
            onPress={() => onSelect(academySelection(academy.id))}
          />
        ))}
        <Hairline />
      </View>
    </View>
  );
}

const INSET = HOME_INSET;

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  bleed: { marginHorizontal: -INSET },
  bannerText: { gap: SPACING.xxs },
  registered: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, marginBottom: SPACING.xs },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  statusIcon: { width: 40, height: 40, borderRadius: RADII.sm, alignItems: "center", justifyContent: "center" },
  statusText: { flex: 1, gap: 2 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  skeletonText: { flex: 1, gap: SPACING.xs },
});
