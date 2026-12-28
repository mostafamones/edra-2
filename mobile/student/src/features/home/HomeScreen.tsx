import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";

import type { AcademiesService, AcademyDetail } from "../../api/academies.ts";
import type { HomeAcademy } from "../../api/studentHome.ts";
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
import { useModel, useServices } from "../../services.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { accessStatus, yearSpan } from "../academy/messages.ts";
import { Reveal } from "../academy/Reveal.tsx";
import { EmptyHome } from "./EmptyHome.tsx";
import { AcademiesSheet, AcademySelector, AccountSheet, Greeting, HomeFrame, HomeHeader, HOME_INSET, Wordmark, useStudentSummary } from "./HomeChrome.tsx";
import { HomeFeedModel, type FeedState } from "./content/feed.ts";
import { AcademyRows, ContinueCarousel, HeroSkeleton, RecordsSection, RowsSkeleton, TodaySection, UpNextCard } from "./content/HomeSections.tsx";
import { HOME_CONTENT_MESSAGES } from "./content/messages.ts";
import { cardView, contentView, heroOf, reconciledDetail, sectionsFor, recordFailures, recordRows, startIndex, todayRow, upNextView, type HomeContentView } from "./content/present.ts";
import { HomeStack } from "./HomeStack.tsx";
import { HomeModel } from "./homeModel.ts";
import { allowedSections, hasTabs, type HomeContext, type HomeNavigation, type HomeSeams } from "./seams.ts";
import { idTarget, otherAcademies, selectionLabel, type HomeSelection } from "./selection.ts";
import { WorkModal, WorkTab } from "../work/WorkScreen.tsx";
import type { WorkOrigin, WorkTarget } from "../work/work.ts";
import { RecordsStack } from "../records/RecordsStack.tsx";
import { canFollowRecordsLink } from "../records/navigation.ts";
import { StudentShell } from "./StudentShell.tsx";
import { SearchStack } from "../search/SearchStack.tsx";
import { shortLevel } from "../../core/level.ts";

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
 * artwork and access state, Continue learning, Today and My records from the student Home feed, and other
 * academies. With no connected academy it is empty Home without tabs. Owns one `HomeModel` and one
 * `HomeFeedModel` per account mount.
 */
export function HomeHost({ service, scope, preferred, onSelect, entrance, onScan, onPaste, onSignOut, notice, seams = {}, footer }: HomeHostProps) {
  const [workModal, setWorkModal] = useState<{ target: WorkTarget; origin: WorkOrigin } | null>(null);
  const recordsOpenLessonRef = useRef<((target: { academyId: string; lessonId: string; title: string }) => void) | undefined>(undefined);
  const openWork = (target: WorkTarget, origin: WorkOrigin) => {
    if (scope.isActive) setWorkModal({ target, origin });
  };
  const openFromHome = (target: WorkTarget) => openWork(target, "Home");
  const work = seams.work;
  if (work) seams = { ...seams, navigation: { ...seams.navigation, openAssignment: openFromHome, openExam: openFromHome }, tabs: { ...seams.tabs, work: (context) => <WorkTab context={context} service={work} /> } };
  const [model] = useState(() => new HomeModel({ service, scope, preferred, onSelect }));
  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);
  const [feed] = useState(() => new HomeFeedModel({ service: seams.feed ?? null, scope, onContextLost: () => model.reload() }));
  useEffect(() => () => feed.dispose(), [feed]);
  const state = useModel(model);
  useModel(feed);
  // The feed follows the ready selection; a refresh re-reads it quietly.
  const feedSelection = state.phase === "ready" ? state.selection : null;
  const { accountEvents, preferences, links } = useServices();
  const { version: accountRevision } = useModel(accountEvents);
  const { pendingDestination } = useModel(links);
  const hour12 = useModel(preferences).value.timeFormat === "12h";
  const [learningRevision, setLearningRevision] = useState(0);
  const [unreadOverride, setUnreadOverride] = useState<number | null>(null);
  useEffect(() => {
    setUnreadOverride(null);
  }, [feed.unread, scope]);
  const refreshCount = state.refreshCount + learningRevision + accountRevision;
  useEffect(() => feed.show(feedSelection, refreshCount), [feed, feedSelection, refreshCount]);
  // Connected Home takes the name and unread state from the feed; the summary seam serves when it's unbound.
  const summary = useStudentSummary(feed.bound ? null : seams.summary, scope, state.refreshCount);
  // A blocked account (staff, unverified number) shows nothing read under its former authority.
  const blocked = state.phase === "blocked";
  const preferredName = blocked ? null : feed.bound ? (feed.account?.name ?? null) : (summary?.preferredName ?? null);
  const avatarUrl = blocked ? null : (feed.bound ? feed.account?.avatarUrl : summary?.avatarUrl) ?? null;
  const effectiveUnread = unreadOverride !== null ? unreadOverride : feed.unread;
  const hasUnread = blocked ? null : feed.bound ? (effectiveUnread === null ? null : effectiveUnread > 0) : (summary?.hasUnread ?? null);
  // Only the first reveal after the welcome animates; switching, retrying or refreshing never replays it.
  const [staged, setStaged] = useState(entrance);
  const unstage = () => setStaged(false);
  useAnnounce(state.phase === "failed" || state.phase === "blocked" ? state.error : null);

  const answer = state.selection && feed.stateFor(state.selection);
  const currentFeed = answer?.status === "ready" ? answer.home : null;
  const detail = state.detail.status === "ready" ? state.detail.detail : null;
  const selectedDetail = state.selection?.kind === "academy" && state.selection.academyId === detail?.academy.id
    ? reconciledDetail(detail, currentFeed ? feed.academy(detail.academy.id) : null)
    : null;
  const connected = state.academies.map((academy) => {
    const access = (selectedDetail?.academy.id === academy.id ? selectedDetail.access : null)
      ?? (currentFeed ? feed.academy(academy.id)?.access : null);
    return access && access !== "active" && access !== academy.access ? { ...academy, access } : academy;
  });
  const context: HomeContext | null =
    state.phase === "ready" && state.selection && scope.isActive
      ? {
          scope,
          openWork: work ? openWork : undefined,
          selection: state.selection,
          academies: connected,
          detail: selectedDetail,
          refreshCount,
          shell: {
            reloadAcademies: () => model.reload(),
            refreshLearning: () => setLearningRevision((revision) => revision + 1),
            avatarUrl,
            select: (selection) => {
              unstage();
              model.select(selection);
            },
            offersAll: model.offersAll,
            preferredName,
            openScanner: onScan,
            openPaste: onPaste,
            openProfile: seams.profile?.open,
            signOut: onSignOut,
          },
        }
      : null;
  const workAvailable = !!(context && work && workModal && canFollowRecordsLink(context, workModal.target.academyId));
  useEffect(() => {
    if (workModal && !workAvailable) setWorkModal(null);
  }, [workModal, workAvailable]);

  if (!scope.isActive) return null;
  if (state.phase === "empty") {
    return <EmptyHome scope={scope} summarySource={seams.summary} onOpenProfile={seams.profile?.open} onScan={onScan} onPaste={onPaste} onSignOut={onSignOut} notice={notice} footer={footer} />;
  }

  const renderFeed = (navigation: HomeNavigation, openNotifications?: () => void, openSearch?: () => void) => (
    <HomeView
      model={model}
      feed={feed}
      staged={staged}
      unstage={unstage}
      preferredName={preferredName}
      avatarUrl={avatarUrl}
      hasUnread={hasUnread}
      context={context}
      seams={{
        ...seams,
        navigation,
        notifications: openNotifications ? { open: openNotifications } : seams.notifications,
      }}
      onOpenSearch={openSearch}
      onScan={onScan}
      onPaste={onPaste}
      onSignOut={onSignOut}
      notice={notice}
      footer={footer}
      hour12={hour12}
      tabbed={hasTabs(seams.tabs) && (state.phase === "loading" || state.phase === "ready")}
    />
  );
  const renderShell = (recordsNavigation?: Pick<HomeNavigation, "openResults" | "openAttendance" | "openClass"> & { openNotifications?: () => void; openLesson?: (target: { academyId: string; lessonId: string; title: string }) => void }) => {
    recordsOpenLessonRef.current = recordsNavigation?.openLesson;
    const navigation = { ...seams.navigation, ...recordsNavigation };
    const openNotifications = recordsNavigation?.openNotifications;
    const androidSearch = Platform.OS === "android" ? seams.search ?? null : null;
    const home = context && (seams.lesson || androidSearch)
      ? (
          <HomeStack
            context={context}
            lesson={seams.lesson}
            pages={seams.lessonPages}
            search={androidSearch}
            renderFeed={(openLesson, openSearch) =>
              renderFeed(openLesson ? { ...navigation, openLesson } : navigation, openNotifications, openSearch)
            }
          />
        )
      : renderFeed(navigation, openNotifications);
    // Failures and blocked accounts use Home without tabs.
    if (!hasTabs(seams.tabs) || (state.phase !== "loading" && state.phase !== "ready")) return home;
    const iosSearch =
      Platform.OS === "ios" && context && seams.search
        ? (onClose: () => void) => (
            <SearchStack
              context={context}
              service={seams.search!}
              lessonPages={seams.lessonPages}
              onClose={onClose}
              tabbed
            />
          )
        : null;
    return <StudentShell home={home} tabs={seams.tabs} context={context} search={iosSearch} />;
  };
  // Revalidating memberships from a focused records screen keeps that screen mounted during the read.
  const recordsContext = context ? { ...context, shell: { ...context.shell, reloadAcademies: () => model.refresh() } } : null;
  return <>
    {seams.records ? (
      <RecordsStack
        context={recordsContext}
        services={seams.records}
        lesson={seams.lesson}
        lessonPages={seams.lessonPages}
        hour12={hour12}
        onUnreadChanged={setUnreadOverride}
        pendingDestination={pendingDestination}
        consumeDestination={() => links.consumeDestination()}
        renderShell={renderShell}
      />
    ) : renderShell()}
    {context && work && workModal && workAvailable && (
      <WorkModal
        key={"assignmentId" in workModal.target ? `assignment:${workModal.target.academyId}:${workModal.target.assignmentId}` : `exam:${workModal.target.academyId}:${workModal.target.examId}`}
        context={context}
        service={work}
        {...workModal}
        onOpenLesson={
          recordsOpenLessonRef.current
            ? (lessonTarget) => {
                setWorkModal(null);
                setTimeout(() => recordsOpenLessonRef.current?.(lessonTarget), Platform.OS === "ios" ? 320 : 0);
              }
            : seams.navigation?.openLesson
              ? (lessonTarget) => {
                  setWorkModal(null);
                  setTimeout(() => seams.navigation?.openLesson?.({ ...lessonTarget, unitId: null }), Platform.OS === "ios" ? 320 : 0);
                }
              : undefined
        }
        close={() => setWorkModal(null)}
      />
    )}
  </>;
}

type HomeViewProps = {
  model: HomeModel;
  feed: HomeFeedModel;
  staged: boolean;
  unstage: () => void;
  preferredName: string | null;
  avatarUrl: string | null;
  hasUnread: boolean | null;
  context: HomeContext | null;
  seams: HomeSeams;
  onOpenSearch?: () => void;
  onScan: () => void;
  onPaste: () => void;
  onSignOut: () => void;
  notice?: string | null;
  footer?: ReactNode;
  hour12: boolean;
  /** Inside the native tab shell (the tab bar provides the bottom inset). */
  tabbed: boolean;
};

function HomeView({ model, feed, staged, unstage, preferredName, avatarUrl, hasUnread, context, seams, onOpenSearch, onScan, onPaste, onSignOut, notice, footer, hour12, tabbed }: HomeViewProps) {
  const state = useModel(model);
  const [choosing, setChoosing] = useState(false);
  const [account, setAccount] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  useEffect(() => {
    if (manualRefreshing && !state.refreshing && !feed.refreshing) {
      setManualRefreshing(false);
    }
  }, [manualRefreshing, state.refreshing, feed.refreshing]);
  const label = selectionLabel(state.selection, state.academies);
  const target = state.phase === "ready" ? idTarget(state.selection, context?.academies ?? state.academies) : null;
  const id = seams.id;
  const select = (selection: HomeSelection) => {
    unstage();
    model.select(selection);
  };
  const retry = () => {
    unstage();
    model.retry();
  };
  useModel(feed);
  const detailError = state.detail.status === "failed" ? state.detail.message : null;
  // One refresh warning: the academy list's, else the content's. Try again re-runs the part that failed.
  const refreshError = state.refreshError ? HOME_CONTENT_MESSAGES.refreshFailed : feed.refreshError ? HOME_CONTENT_MESSAGES.refreshFailed : null;
  const retryRefresh = () => (state.refreshError ? model.refresh() : feed.retry());
  useAnnounce(detailError ?? refreshError ?? notice);
  const content: ContentProps = { feed, navigation: seams.navigation ?? null, staged, hour12, onSelect: select };

  return (
    <HomeFrame
      tabbed={tabbed}
      refreshing={manualRefreshing}
      onRefresh={
        state.phase === "ready"
          ? () => {
              unstage();
              setManualRefreshing(true);
              model.refresh();
            }
          : undefined
      }
    >
      <Reveal stage="header" enabled={staged}>
        <HomeHeader
          leading={label && state.phase === "ready" ? <AcademySelector label={label} onPress={() => setChoosing(true)} /> : <Wordmark />}
          onOpenSearch={state.phase === "ready" ? onOpenSearch : undefined}
          onOpenId={id && target ? () => id.open(target.academyId) : undefined}
          preferredName={preferredName}
          avatarUrl={avatarUrl}
          onOpenAccount={seams.profile?.open ?? (() => setAccount(true))}
        />
      </Reveal>
      <Reveal stage="greeting" enabled={staged} style={styles.greeting}>
        <Greeting preferredName={preferredName} onOpenNotifications={seams.notifications?.open} hasUnread={hasUnread} />
        {notice ? <InlineFeedback tone="danger" title={notice} /> : null}
        {!detailError && refreshError ? <InlineFeedback tone="warning" title={refreshError} actionLabel="Try again" onAction={retryRefresh} /> : null}
      </Reveal>

      {state.phase === "loading" ? <HomeSkeleton content={feed.bound} /> : null}
      {state.phase === "failed" ? <InlineFeedback tone="danger" title={state.error ?? ""} actionLabel="Try again" onAction={retry} /> : null}
      {state.phase === "blocked" ? <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={onSignOut} /> : null}
      {state.phase === "ready" && context ? (
        context.selection.kind === "all" ? (
          <AllAcademiesHome context={context} {...content} />
        ) : context.detail ? (
          <AcademyHome detail={context.detail} context={context} {...content} />
        ) : state.detail.status === "failed" ? (
          <InlineFeedback tone="danger" title={state.detail.message} actionLabel="Try again" onAction={retry} />
        ) : (
          <HomeSkeleton content={feed.bound} />
        )
      ) : null}
      {footer}

      <AcademiesSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        academies={context?.academies ?? state.academies}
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

/**
 * Layout-matched placeholders. With Home's content: the hero and its indicator, then Today and My records
 * with two rows each. Without it: the banner and the record rows.
 */
function HomeSkeleton({ content }: { content: boolean }) {
  if (content) {
    return (
      <>
        <HeroSkeleton />
        <RowsSkeleton title={HOME_CONTENT_MESSAGES.today} />
        <RowsSkeleton title={HOME_CONTENT_MESSAGES.records} />
      </>
    );
  }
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

type ContentProps = { feed: HomeFeedModel; navigation: HomeNavigation | null; staged: boolean; hour12: boolean; onSelect: (selection: HomeSelection) => void };
type SectionProps = ContentProps & { context: HomeContext };

/** The feed's content for this selection, or its loading or failure state. */
function useContent(feed: HomeFeedModel, context: HomeContext): { state: FeedState; view: HomeContentView | null } {
  useModel(feed);
  const state = feed.stateFor(context.selection);
  return { state, view: state.status === "ready" ? contentView(state.home) : null };
}

/**
 * One academy: the hero (Continue learning, else the next class on a new term, else the academy banner),
 * access state, Today and My records as access allows, then the other academies. Without the Home API the
 * banner and the record's level, track and group show.
 */
function AcademyHome({ detail, context, feed, navigation, staged, hour12, onSelect }: SectionProps & { detail: AcademyDetail }) {
  const allowed = allowedSections(detail);
  const { state, view } = useContent(feed, context);
  const status = accessStatus(detail.access, detail.academy.name);
  const academy = feed.academy(detail.academy.id);
  const banner = <AcademyBanner detail={detail} academy={academy} />;
  const sections = feed.bound && allowed.size > 0;
  const showRecord = detail.access === "not_started" || (detail.access === "active" && !feed.bound);
  const others = otherAcademies(context.selection, context.academies);
  return (
    <>
      <Reveal stage="hero" enabled={staged} style={styles.stack}>
        {sections && allowed.has("continueLearning") ? <Hero state={state} view={view} navigation={navigation} hour12={hour12} academyId={detail.academy.id} fallback={banner} retry={() => feed.retry()} /> : banner}
      </Reveal>
      <Reveal stage="daily" enabled={staged} style={styles.stack}>
        {status ? <StatusLine icon={statusIcon(detail.access)} tone={status.tone} title={status.title} message={status.message} /> : null}
        {showRecord ? <RecordRows detail={detail} /> : null}
        {sections && state.status === "failed" ? <InlineFeedback tone="danger" title={state.message} actionLabel="Try again" onAction={() => feed.retry()} /> : null}
        {sections && allowed.has("today") ? <Today state={state} view={view} navigation={navigation} hour12={hour12} retry={() => feed.retry()} /> : null}
      </Reveal>
      {sections && allowed.has("records") ? (
        <Reveal stage="records" enabled={staged}>
          <Records state={state} view={view} navigation={navigation} academyId={detail.academy.id} retry={() => feed.retry()} />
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

/** All academies: the content across academies (each item gated by its academy's access), then each academy to open. */
function AllAcademiesHome({ context, feed, navigation, staged, hour12, onSelect }: SectionProps) {
  const { state, view } = useContent(feed, context);
  const access = state.status === "ready" ? state.home.academies : context.academies;
  const showToday = access.some((academy) => sectionsFor(academy.access).has("today"));
  const showRecords = access.some((academy) => sectionsFor(academy.access).has("records"));
  return (
    <>
      {feed.bound ? (
        <>
          <Reveal stage="hero" enabled={staged} style={styles.stack}>
            {showToday ? <Hero state={state} view={view} navigation={navigation} hour12={hour12} academyId={null} fallback={null} retry={() => feed.retry()} /> : null}
          </Reveal>
          <Reveal stage="daily" enabled={staged} style={styles.stack}>
            {state.status === "failed" ? <InlineFeedback tone="danger" title={state.message} actionLabel="Try again" onAction={() => feed.retry()} /> : null}
            {showToday ? <Today state={state} view={view} navigation={navigation} hour12={hour12} retry={() => feed.retry()} /> : null}
          </Reveal>
          <Reveal stage="records" enabled={staged}>
            {showRecords ? <Records state={state} view={view} navigation={navigation} academyId={null} retry={() => feed.retry()} /> : null}
          </Reveal>
        </>
      ) : null}
      <Reveal stage="navigation" enabled={staged}>
        <AcademyRows title="Your academies" academies={context.academies} onSelect={onSelect} />
      </Reveal>
    </>
  );
}

type PartProps = { state: FeedState; view: HomeContentView | null; navigation: HomeNavigation | null };

/** Continue learning, else the next class, else `fallback` (the academy banner, or nothing in All academies). */
function Hero({ state, view, navigation, hour12, academyId, fallback, retry }: PartProps & { hour12: boolean; academyId: string | null; fallback: ReactNode; retry: () => void }) {
  if (state.status === "loading") return <HeroSkeleton />;
  if (state.status !== "ready" || !view) return <>{fallback}</>;
  const home = state.home;
  const hero = heroOf(view);
  const learningFailed = view.unavailable.has("continue_learning") ? (
    <InlineFeedback tone="danger" title={HOME_CONTENT_MESSAGES.learningUnavailable} actionLabel="Try again" onAction={retry} />
  ) : null;
  if (hero.kind === "learning") {
    const cards = view.cards.map((card, index) => cardView(card, home.academies, navigation, { index, count: view.cards.length }));
    // Keyed by the card set's owner, so a different selection starts afresh while a refresh keeps the position.
    return (
      <>
        <ContinueCarousel key={academyId ?? "all"} cards={cards} initialIndex={startIndex(view.cards, academyId)} />
        {learningFailed}
      </>
    );
  }
  if (hero.kind === "upNext") {
    const owner = home.academies.find((academy) => academy.id === hero.item.academyId) ?? null;
    return <UpNextCard view={upNextView(hero.item, home, navigation, undefined, hour12)} artwork={owner?.bannerArtwork ?? null} artworkColor={owner?.bannerColor ?? null} />;
  }
  return (
    <>
      {fallback}
      {learningFailed}
    </>
  );
}

function Today({ state, view, navigation, hour12, retry }: PartProps & { hour12: boolean; retry: () => void }) {
  const now = useNow(state);
  if (state.status === "loading") return <RowsSkeleton title={HOME_CONTENT_MESSAGES.today} />;
  if (state.status !== "ready" || !view) return null;
  const rows = view.today.map((item) => todayRow(item, state.home, now, navigation, undefined, hour12));
  return <TodaySection rows={rows} failed={view.unavailable.has("today")} onRetry={retry} />;
}

function Records({ state, view, navigation, academyId, retry }: PartProps & { academyId: string | null; retry: () => void }) {
  if (state.status === "loading") return <RowsSkeleton title={HOME_CONTENT_MESSAGES.records} />;
  if (state.status !== "ready" || !view) return null;
  return <RecordsSection rows={recordRows(view, academyId, navigation)} failures={recordFailures(view.unavailable)} onRetry={retry} />;
}

/** The time a feed answer is shown against (past-due deadlines); renewed with every answer. */
function useNow(state: FeedState): Date {
  const home = state.status === "ready" ? state.home : null;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => setNow(new Date()), [home]);
  return now;
}

function statusIcon(access: AcademyDetail["access"]): IconName {
  return access === "suspended" ? "lock-password" : access === "not_started" ? "calendar-03" : "information-circle";
}

/** The academy artwork with its year, name and the record's school level; "Registered" before teaching starts. */
function AcademyBanner({ detail, academy }: { detail: AcademyDetail; academy: HomeAcademy | null }) {
  const { colors } = useTheme();
  const registered = detail.access === "not_started";
  const year = detail.startYear ? yearSpan(detail.startYear) : null;
  const level = detail.record?.levelName ? shortLevel(detail.record.levelName) : null;
  return (
    <ArtworkBanner artwork={academy?.bannerArtwork ?? detail.academy.icon} color={academy?.bannerColor} variant="banner" minHeight={148} accessibilityLabel="">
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

const INSET = HOME_INSET;

const styles = StyleSheet.create({
  greeting: { gap: SPACING.md, marginVertical: -SPACING.xxs },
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
