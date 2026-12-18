import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native'
import { Card, CenterState, Notice, PrimaryButton, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type as designType } from '../../design/type.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import { formatCairoDateTime } from './cairoTime.ts'
import {
  AnnouncementCard,
  AuthorAvatar,
  ReactionBar,
  RecordCard,
  SectionCard,
  SegmentedControl,
  StatusPill,
  stateLabel,
  stateTone,
} from './components.tsx'
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  canHoldOnPublish,
  failureReasonText,
  isValidSingleEmoji,
  type AnnouncementDeps,
  type AnnouncementRecord,
  type Box,
  type Delivery,
  type Target,
  type TargetKind,
} from './contract.ts'
import { AnnouncementsModel, type TimingChoice } from './model.ts'

export type AnnouncementsScreenProps = {
  deps: AnnouncementDeps
  platform: SessionsPlatform
  initialBox: 'sent' | 'received' | 'drafts'
  prefill?: { target: Target; records: AnnouncementRecord[] }
  onClose: () => void
  onRefreshUnread: () => void
  onOpenRecord: (record: AnnouncementRecord) => void
}

type Route =
  | 'list'
  | 'detail'
  | 'composer'
  | 'preview'
  | 'audiencePicker'
  | 'recordPicker'
  | 'reactors'
  | 'customEmoji'

const BOX_OPTIONS: readonly { value: Box; label: string }[] = [
  { value: 'sent', label: 'Sent' },
  { value: 'drafts', label: 'Drafts' },
  { value: 'received', label: 'Received' },
]

const DELIVERY_OPTIONS: readonly { value: Delivery; label: string }[] = [
  { value: 'students', label: 'Students' },
  { value: 'parents', label: 'Parents' },
  { value: 'both', label: 'Both' },
]

type AudienceFilterKind = Exclude<TargetKind, 'academy' | 'staff'> | 'all'

const AUDIENCE_FILTERS: readonly { value: AudienceFilterKind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'level', label: 'Levels' },
  { value: 'group', label: 'Groups' },
  { value: 'session', label: 'Sessions' },
  { value: 'class', label: 'Classes' },
  { value: 'assignment', label: 'Assignments' },
  { value: 'exam', label: 'Exams' },
  { value: 'student', label: 'Students' },
]

export function AnnouncementsScreen({
  deps,
  platform,
  initialBox,
  prefill,
  onClose,
  onRefreshUnread,
  onOpenRecord,
}: AnnouncementsScreenProps) {
  const theme = useTheme()
  const bottomInset = platform.useBottomInset()
  const openedWithPrefill = useRef(!!prefill)

  const model = useMemo(
    () => new AnnouncementsModel(deps, { initialBox, prefill, onRefreshUnread }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deps.context.academyId, deps.context.epoch],
  )

  useSyncExternalStore(model.subscribe, () => model.version)

  const [route, setRoute] = useState<Route>(() => (prefill ? 'composer' : 'list'))
  const [composerOrigin, setComposerOrigin] = useState<'list' | 'detail'>('list')

  // Search inputs for pickers & custom emoji
  const [audienceQuery, setAudienceQuery] = useState('')
  const [audienceKind, setAudienceKind] = useState<AudienceFilterKind>('all')
  const [recordQuery, setRecordQuery] = useState('')
  const [customEmoji, setCustomEmoji] = useState('')
  const [customEmojiError, setCustomEmojiError] = useState<string | null>(null)

  useEffect(() => {
    void model.loadContext()
    if (!prefill) {
      void model.loadList('initial')
    }
    return () => model.dispose()
  }, [model, prefill])

  // Debounced list search
  const listSearchMounted = useRef(false)
  useEffect(() => {
    if (!listSearchMounted.current) {
      listSearchMounted.current = true
      return
    }
    const timer = setTimeout(() => {
      void model.loadList('initial')
    }, 300)
    return () => clearTimeout(timer)
  }, [model, model.searchQuery])

  // Debounced audience picker search
  useEffect(() => {
    if (route !== 'audiencePicker') return
    const timer = setTimeout(() => {
      void model.searchAudience(audienceQuery, audienceKind === 'all' ? null : audienceKind)
    }, 250)
    return () => clearTimeout(timer)
  }, [model, route, audienceQuery, audienceKind])

  // Debounced record picker search
  useEffect(() => {
    if (route !== 'recordPicker') return
    const timer = setTimeout(() => {
      void model.searchRecords(recordQuery, 'initial')
    }, 250)
    return () => clearTimeout(timer)
  }, [model, route, recordQuery])

  const handleCancelComposer = useCallback(() => {
    const leave = () => {
      model.closeComposer()
      if (openedWithPrefill.current && composerOrigin === 'list') {
        onClose()
      } else {
        setRoute(composerOrigin)
      }
    }
    if (model.isComposerDirty()) {
      platform.present({
        style: 'alert',
        title: 'Discard changes?',
        message: 'Your unsaved changes will be lost.',
        actions: [
          { title: 'Keep editing', role: 'cancel' },
          { title: 'Discard', role: 'destructive', onPress: leave },
        ],
      })
      return
    }
    leave()
  }, [model, composerOrigin, onClose, platform])

  const handleBack = useCallback(() => {
    switch (route) {
      case 'preview':
      case 'audiencePicker':
      case 'recordPicker':
        setRoute('composer')
        return true
      case 'reactors':
      case 'customEmoji':
        setRoute('detail')
        return true
      case 'composer':
        handleCancelComposer()
        return true
      case 'detail':
        model.closeDetail()
        setRoute('list')
        return true
      case 'list':
        onClose()
        return true
    }
  }, [route, handleCancelComposer, model, onClose])

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBack)
    return () => sub.remove()
  }, [handleBack])

  const handleOpenDetail = (id: string, unread: boolean | null) => {
    setRoute('detail')
    void model.openDetail(id, unread === true)
  }

  const handleOpenNewComposer = () => {
    setComposerOrigin('list')
    model.openNewComposer()
    setRoute('composer')
  }

  const handleSubmitComposer = async (intent: 'draft' | 'primary') => {
    const check = model.validateForSubmit(intent)
    if (!check.ok) {
      await model.submitComposer(intent)
      return
    }
    const run = async () => {
      const res = await model.submitComposer(intent)
      if (res.ok) {
        if (openedWithPrefill.current && composerOrigin === 'list') {
          onClose()
        } else {
          setRoute(composerOrigin)
        }
      }
    }
    if (check.requiresConfirmation && check.confirmationTitle) {
      platform.present({
        style: 'alert',
        title: check.confirmationTitle,
        message: check.confirmationMessage ?? undefined,
        actions: [
          { title: 'Cancel', role: 'cancel' },
          { title: 'Publish', onPress: () => void run() },
        ],
      })
      return
    }
    await run()
  }

  // Status filter menu items for Sent / Drafts
  const statusMenuItems: MenuItem[] = useMemo(() => {
    if (model.box === 'sent') {
      return [
        { key: 'all', title: 'All', checked: model.statusFilter === null, onPress: () => model.setStatusFilter(null) },
        { key: 'published', title: 'Published', checked: model.statusFilter === 'published', onPress: () => model.setStatusFilter('published') },
        { key: 'withdrawn', title: 'Withdrawn', checked: model.statusFilter === 'withdrawn', onPress: () => model.setStatusFilter('withdrawn') },
      ]
    }
    if (model.box === 'drafts') {
      return [
        { key: 'all', title: 'All', checked: model.statusFilter === null, onPress: () => model.setStatusFilter(null) },
        { key: 'draft', title: 'Draft', checked: model.statusFilter === 'draft', onPress: () => model.setStatusFilter('draft') },
        { key: 'scheduled', title: 'Scheduled', checked: model.statusFilter === 'scheduled', onPress: () => model.setStatusFilter('scheduled') },
        { key: 'failed', title: 'Not published', checked: model.statusFilter === 'failed', onPress: () => model.setStatusFilter('failed') },
      ]
    }
    return []
  }, [model, model.box, model.statusFilter])

  const statusPillTitle = useMemo(() => {
    switch (model.statusFilter) {
      case 'published':
        return 'Published'
      case 'withdrawn':
        return 'Withdrawn'
      case 'draft':
        return 'Draft'
      case 'scheduled':
        return 'Scheduled'
      case 'failed':
        return 'Not published'
      default:
        return 'All statuses'
    }
  }, [model.statusFilter])

  // Render LIST
  if (route === 'list') {
    const canCreate = model.staffContext?.can_publish === true
    const hasFilter = model.searchQuery.trim().length > 0 || model.statusFilter !== null

    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Announcements"
          leading={{ title: 'Close', icon: 'hugeicons-cancel-01', role: 'cancel', onPress: onClose }}
          trailing={canCreate ? { title: 'New', icon: 'hugeicons-add-01', onPress: handleOpenNewComposer } : undefined}
          search={{
            value: model.searchQuery,
            onChange: (text) => model.setSearchQuery(text),
            placeholder: 'Search title or audience',
          }}
        />

        <View style={styles.controlsBar}>
          <SegmentedControl
            options={BOX_OPTIONS}
            value={model.box}
            onChange={(box) => model.setBox(box)}
            accessibilityLabel="Announcement mailbox"
          />
          {statusMenuItems.length > 0 && (
            <View style={styles.filterRow}>
              <platform.PillMenu
                title={statusPillTitle}
                accessibilityLabel="Filter by status"
                icon="hugeicons-filter-horizontal"
                items={statusMenuItems}
              />
            </View>
          )}
        </View>

        {model.listState === 'loading' && model.items.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : model.listState === 'failed' && model.items.length === 0 ? (
          <CenterState
            icon="hugeicons-alert-02"
            title="Couldn't load announcements"
            detail={model.listError}
            primary={{ title: 'Retry', onPress: () => void model.loadList('initial') }}
            warn
          />
        ) : model.items.length === 0 ? (
          <CenterState
            icon="hugeicons-notification-02"
            title={hasFilter ? 'No matching announcements' : `No ${model.box} announcements`}
            primary={
              hasFilter
                ? {
                    title: 'Clear filters',
                    onPress: () => {
                      model.setStatusFilter(null)
                      model.setSearchQuery('')
                    },
                  }
                : canCreate && model.box !== 'received'
                  ? { title: 'New announcement', onPress: handleOpenNewComposer }
                  : undefined
            }
          />
        ) : (
          <FlatList
            data={model.items}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(bottomInset, 16) + 16 }]}
            refreshControl={
              <RefreshControl
                refreshing={model.listState === 'refreshing'}
                onRefresh={() => void model.loadList('refresh')}
              />
            }
            renderItem={({ item }) => (
              <AnnouncementCard
                item={item}
                platform={platform}
                onPress={() => handleOpenDetail(item.id, item.unread)}
              />
            )}
            ListFooterComponent={
              model.hasMore ? (
                <View style={styles.showMoreWrap}>
                  <SecondaryButton
                    title={model.listState === 'loadingMore' ? 'Loading...' : 'Show more'}
                    disabled={model.listState === 'loadingMore'}
                    onPress={() => void model.loadList('more')}
                  />
                </View>
              ) : undefined
            }
          />
        )}
      </View>
    )
  }

  // Render DETAIL
  if (route === 'detail') {
    const d = model.detail
    const menuItems: MenuItem[] = []
    if (d) {
      if (d.actions.edit) {
        menuItems.push({
          key: 'edit',
          title: 'Edit',
          icon: 'hugeicons-pencil-edit-02',
          onPress: () => {
            setComposerOrigin('detail')
            model.openEditComposer(d)
            setRoute('composer')
          },
        })
      }
      if (d.actions.correct) {
        menuItems.push({
          key: 'correct',
          title: 'Correct',
          icon: 'hugeicons-edit-02',
          onPress: () => {
            setComposerOrigin('detail')
            model.openCorrectionComposer(d)
            setRoute('composer')
          },
        })
      }
      if (d.actions.cancel_schedule) {
        menuItems.push({
          key: 'cancel_schedule',
          title: 'Cancel schedule',
          icon: 'hugeicons-calendar-03',
          onPress: () => {
            platform.present({
              style: 'alert',
              title: 'Cancel schedule?',
              message: 'This announcement will return to Drafts.',
              actions: [
                { title: 'Keep scheduled', role: 'cancel' },
                { title: 'Return to draft', onPress: () => void model.cancelCurrentSchedule() },
              ],
            })
          },
        })
      }
      if (d.actions.withdraw) {
        menuItems.push({
          key: 'withdraw',
          title: 'Withdraw',
          icon: 'hugeicons-notification-off-01',
          destructive: true,
          onPress: () => {
            platform.present({
              style: 'alert',
              title: 'Withdraw announcement?',
              message: 'Recipients lose access immediately. Withdrawn announcements and their history are deleted after 5 minutes.',
              actions: [
                { title: 'Cancel', role: 'cancel' },
                { title: 'Withdraw', role: 'destructive', onPress: () => void model.withdrawCurrent() },
              ],
            })
          },
        })
      }
      if (d.actions.delete) {
        menuItems.push({
          key: 'delete',
          title: 'Delete',
          icon: 'hugeicons-delete-02',
          destructive: true,
          onPress: () => {
            platform.present({
              style: 'alert',
              title: 'Delete announcement?',
              message: 'This cannot be undone.',
              actions: [
                { title: 'Cancel', role: 'cancel' },
                {
                  title: 'Delete',
                  role: 'destructive',
                  onPress: () => {
                    void model.deleteCurrent().then((ok) => {
                      if (ok) setRoute('list')
                    })
                  },
                },
              ],
            })
          },
        })
      }
    }

    const failureText = d?.state === 'failed' ? failureReasonText(d.failure) : null

    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Announcement"
          leading={{
            title: 'Back',
            icon: 'hugeicons-chevron-left',
            role: 'cancel',
            onPress: () => {
              model.closeDetail()
              setRoute('list')
            },
          }}
          trailing={undefined}
        />

        {menuItems.length > 0 && (
          <View style={styles.detailActionBar}>
            <platform.Menu items={menuItems} accessibilityLabel="Announcement actions">
              <View style={[styles.morePill, { backgroundColor: theme.fill }]}>
                <platform.Icon name="hugeicons-more-horizontal" size={20} color={theme.text} />
              </View>
            </platform.Menu>
          </View>
        )}

        {model.detailState === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : model.detailState === 'withdrawn' ? (
          <CenterState
            icon="hugeicons-notification-off-01"
            title="Announcement withdrawn"
            detail={model.detailError ?? 'This announcement has been withdrawn.'}
          />
        ) : model.detailState === 'failed' || !d ? (
          <CenterState
            icon="hugeicons-alert-02"
            title="Couldn't load announcement"
            detail={model.detailError}
            primary={model.detailId ? { title: 'Retry', onPress: () => void model.openDetail(model.detailId!) } : undefined}
            warn
          />
        ) : (
          <ScrollView
            contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(bottomInset, 16) + 24 }]}
          >
            {!!model.mutationError && (
              <Notice icon="hugeicons-alert-02" title="Action failed" detail={model.mutationError} tone="warning" />
            )}

            {!!failureText && (
              <Notice icon="hugeicons-alert-02" title="Not published" detail={failureText} tone="warning" />
            )}

            <Card padded style={styles.detailCard}>
              <View style={styles.cardHeader}>
                <AuthorAvatar name={d.author.name} size={36} />
                <View style={styles.cardAuthorWrap}>
                  <Text variant="title">{d.author.name ?? 'Staff'}</Text>
                  <Text variant="caption" color={theme.muted}>
                    {formatCairoDateTime(d.published_at ?? d.scheduled_for ?? d.updated_at)}
                  </Text>
                </View>
                <View style={styles.cardBadges}>
                  {d.state !== 'published' && <StatusPill label={stateLabel(d.state)} tone={stateTone(d.state)} />}
                  {!!d.edited_at && <StatusPill label="Edited" />}
                </View>
              </View>

              <Text variant="section" accessibilityRole="header">
                {d.title}
              </Text>
              <Text variant="body" selectable>
                {d.body}
              </Text>

              {d.state === 'scheduled' && !!d.scheduled_for && (
                <Text variant="caption" color={theme.accentText}>
                  {`Scheduled for ${formatCairoDateTime(d.scheduled_for)} (Cairo)`}
                </Text>
              )}

              {!!d.publish_on && (
                <Text variant="caption" color={theme.accentText}>
                  Publishes automatically when the attached record is released
                </Text>
              )}
            </Card>

            {d.records.length > 0 && (
              <SectionCard title="Attached record">
                {d.records.map((rec) => (
                  <RecordCard
                    key={`${rec.kind}:${rec.id}`}
                    record={rec}
                    platform={platform}
                    onPress={rec.label !== null ? () => onOpenRecord(rec) : undefined}
                  />
                ))}
              </SectionCard>
            )}

            <SectionCard title="Audience">
              {d.mode === 'students' && d.delivery && (
                <Text variant="caption" color={theme.muted}>
                  {d.delivery === 'both'
                    ? 'Students and parents'
                    : d.delivery === 'students'
                      ? 'Students only'
                      : 'Parents only'}
                </Text>
              )}
              <View style={styles.chipWrap}>
                {d.targets.map((t, idx) => (
                  <View key={`${t.kind}:${t.id ?? idx}`} style={[styles.chip, { backgroundColor: theme.fill }]}>
                    <Text variant="callout">{t.label}</Text>
                  </View>
                ))}
              </View>
            </SectionCard>

            {d.recipients && d.recipients.read && (
              <SectionCard title="Read progress">
                {d.mode === 'staff' ? (
                  <Text variant="callout">
                    {`Staff: ${d.recipients.read.staff} / ${d.recipients.staff}`}
                  </Text>
                ) : (
                  <View style={styles.readGrid}>
                    {d.recipients.students > 0 && (
                      <Text variant="callout">
                        {`Students: ${d.recipients.read.students} / ${d.recipients.students}`}
                      </Text>
                    )}
                    {d.recipients.parents > 0 && (
                      <Text variant="callout">
                        {`Parents: ${d.recipients.read.parents} / ${d.recipients.parents}`}
                      </Text>
                    )}
                  </View>
                )}
              </SectionCard>
            )}

            <SectionCard title="Reactions">
              <ReactionBar
                reactions={d.reactions}
                myReaction={d.my_reaction}
                canReact={d.actions.react}
                canSeeReactors={d.can_see_reactors}
                busy={model.mutating}
                platform={platform}
                onToggle={(emoji) => void model.toggleReaction(emoji)}
                onCustomEmoji={() => {
                  setCustomEmoji('')
                  setCustomEmojiError(null)
                  setRoute('customEmoji')
                }}
                onOpenReactors={() => {
                  setRoute('reactors')
                  void model.loadReactors(d.id)
                }}
              />
            </SectionCard>
          </ScrollView>
        )}
      </View>
    )
  }

  // Render REACTORS
  if (route === 'reactors') {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Reactions"
          leading={{ title: 'Back', icon: 'hugeicons-chevron-left', role: 'cancel', onPress: () => setRoute('detail') }}
        />
        {model.reactorsState === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : model.reactorsState === 'failed' ? (
          <CenterState
            icon="hugeicons-alert-02"
            title="Couldn't load reactions"
            detail={model.reactorsError}
            primary={model.detail ? { title: 'Retry', onPress: () => void model.loadReactors(model.detail!.id) } : undefined}
            warn
          />
        ) : model.reactors.length === 0 ? (
          <CenterState icon="hugeicons-notification-02" title="No reactions yet" />
        ) : (
          <FlatList
            data={model.reactors}
            keyExtractor={(item, idx) => `${item.kind}:${item.reacted_at}:${idx}`}
            contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(bottomInset, 16) + 16 }]}
            renderItem={({ item }) => (
              <Card padded style={styles.reactorRow}>
                <Text variant="title">{item.emoji}</Text>
                <View style={styles.cardAuthorWrap}>
                  <Text variant="callout">{item.name ?? 'Recipient'}</Text>
                  <Text variant="caption" color={theme.muted}>
                    {`${item.kind} · ${formatCairoDateTime(item.reacted_at)}`}
                  </Text>
                </View>
              </Card>
            )}
          />
        )}
      </View>
    )
  }

  // Render CUSTOM EMOJI
  if (route === 'customEmoji') {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Custom reaction"
          leading={{ title: 'Cancel', role: 'cancel', onPress: () => setRoute('detail') }}
          trailing={{
            title: 'React',
            role: 'confirm',
            onPress: () => {
              const trimmed = customEmoji.trim()
              if (!isValidSingleEmoji(trimmed)) {
                setCustomEmojiError('Enter one emoji.')
                return
              }
              void model.toggleReaction(trimmed).then((ok) => {
                if (ok) setRoute('detail')
              })
            },
          }}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
          <View style={styles.scrollContent}>
            <Card padded style={styles.detailCard}>
              <TextInput
                value={customEmoji}
                onChangeText={(t) => {
                  setCustomEmoji(t)
                  setCustomEmojiError(null)
                }}
                placeholder="Emoji"
                placeholderTextColor={theme.muted}
                autoFocus
                maxLength={16}
                style={[designType.title, styles.emojiInput, { color: theme.text, backgroundColor: theme.fill }]}
              />
              {!!customEmojiError && (
                <Text variant="caption" color={theme.danger}>
                  {customEmojiError}
                </Text>
              )}
            </Card>
          </View>
        </KeyboardAvoidingView>
      </View>
    )
  }

  // Render AUDIENCE PICKER
  if (route === 'audiencePicker' && model.composer) {
    const isManager = model.staffContext?.manager === true
    const selectedKeys = new Set(model.composer.targets.map((t) => `${t.kind}:${t.id ?? ''}`))

    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Audience"
          leading={{ title: 'Done', role: 'cancel', onPress: () => setRoute('composer') }}
          search={{
            value: audienceQuery,
            onChange: setAudienceQuery,
            placeholder: 'Search audience',
            alwaysVisible: true,
          }}
        />

        {isManager && (
          <View style={styles.managerShortcuts}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                model.addTarget({ kind: 'academy', id: null, label: 'Entire academy' })
                setRoute('composer')
              }}
              style={[
                styles.shortcutChip,
                {
                  backgroundColor: selectedKeys.has('academy:') ? theme.soft : theme.fill,
                  borderColor: selectedKeys.has('academy:') ? theme.accent : theme.border,
                },
              ]}
            >
              <Text variant="callout" color={selectedKeys.has('academy:') ? theme.accentText : theme.text}>
                Entire academy
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                model.addTarget({ kind: 'staff', id: null, label: 'All staff' })
                setRoute('composer')
              }}
              style={[
                styles.shortcutChip,
                {
                  backgroundColor: selectedKeys.has('staff:') ? theme.soft : theme.fill,
                  borderColor: selectedKeys.has('staff:') ? theme.accent : theme.border,
                },
              ]}
            >
              <Text variant="callout" color={selectedKeys.has('staff:') ? theme.accentText : theme.text}>
                All staff
              </Text>
            </Pressable>
          </View>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
          style={styles.filterScroll}
        >
          {AUDIENCE_FILTERS.map((f) => {
            const active = audienceKind === f.value
            return (
              <Pressable
                key={f.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setAudienceKind(f.value)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? theme.soft : theme.fill,
                    borderColor: active ? theme.accent : theme.border,
                  },
                ]}
              >
                <Text variant="caption" color={active ? theme.accentText : theme.text}>
                  {f.label}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>

        {model.audienceSearchState === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : model.audienceSearchState === 'failed' ? (
          <CenterState
            icon="hugeicons-alert-02"
            title="Couldn't search audience"
            detail={model.audienceSearchError}
            primary={{
              title: 'Retry',
              onPress: () => void model.searchAudience(audienceQuery, audienceKind === 'all' ? null : audienceKind),
            }}
            warn
          />
        ) : model.audienceOptions.length === 0 ? (
          <CenterState icon="hugeicons-user-group" title="No matching options" />
        ) : (
          <FlatList
            data={model.audienceOptions}
            keyExtractor={(item) => `${item.kind}:${item.id}`}
            contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(bottomInset, 16) + 16 }]}
            renderItem={({ item }) => {
              const selected = selectedKeys.has(`${item.kind}:${item.id}`)
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (selected) {
                      model.removeTarget(item.kind, item.id)
                    } else {
                      model.addTarget({ kind: item.kind, id: item.id, label: item.label })
                    }
                  }}
                >
                  <Card padded style={styles.pickerRow}>
                    <View style={styles.cardAuthorWrap}>
                      <Text variant="callout">{item.label}</Text>
                      {!!item.detail && (
                        <Text variant="caption" color={theme.muted}>
                          {item.detail}
                        </Text>
                      )}
                    </View>
                    {selected && <platform.Icon name="hugeicons-tick-02" size={20} color={theme.accentText} />}
                  </Card>
                </Pressable>
              )
            }}
          />
        )}
      </View>
    )
  }

  // Render RECORD PICKER
  if (route === 'recordPicker' && model.composer) {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Attach record"
          leading={{ title: 'Back', icon: 'hugeicons-chevron-left', role: 'cancel', onPress: () => setRoute('composer') }}
          search={{
            value: recordQuery,
            onChange: setRecordQuery,
            placeholder: 'Search records',
            alwaysVisible: true,
          }}
        />
        {model.recordsSearchState === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : model.recordsSearchState === 'failed' && model.recordOptions.length === 0 ? (
          <CenterState
            icon="hugeicons-alert-02"
            title="Couldn't load records"
            detail={model.recordsSearchError}
            primary={{ title: 'Retry', onPress: () => void model.searchRecords(recordQuery, 'initial') }}
            warn
          />
        ) : model.recordOptions.length === 0 ? (
          <CenterState icon="hugeicons-file-02" title="No records found" />
        ) : (
          <FlatList
            data={model.recordOptions}
            keyExtractor={(item) => `${item.kind}:${item.id}`}
            contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(bottomInset, 16) + 16 }]}
            renderItem={({ item }) => (
              <RecordCard
                record={item}
                platform={platform}
                onPress={() => {
                  model.attachRecord(item)
                  setRoute('composer')
                }}
              />
            )}
            ListFooterComponent={
              model.recordsHasMore ? (
                <View style={styles.showMoreWrap}>
                  <SecondaryButton
                    title={model.recordsSearchState === 'loadingMore' ? 'Loading...' : 'Show more'}
                    disabled={model.recordsSearchState === 'loadingMore'}
                    onPress={() => void model.searchRecords(recordQuery, 'more')}
                  />
                </View>
              ) : undefined
            }
          />
        )}
      </View>
    )
  }

  // Render PREVIEW
  if (route === 'preview' && model.composer) {
    const c = model.composer
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <platform.Header
          title="Preview"
          leading={{ title: 'Back', icon: 'hugeicons-chevron-left', role: 'cancel', onPress: () => setRoute('composer') }}
        />
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(bottomInset, 16) + 24 }]}>
          <Card padded style={styles.detailCard}>
            <Text variant="section">{c.title.trim() || 'Untitled'}</Text>
            <Text variant="body">{c.body}</Text>
          </Card>
          {c.record && (
            <SectionCard title="Attached record">
              <RecordCard record={c.record} platform={platform} />
            </SectionCard>
          )}
          <SectionCard title="Audience">
            <Text variant="callout">
              {c.targets.map((t) => t.label).join(', ') || 'None selected'}
            </Text>
          </SectionCard>
        </ScrollView>
      </View>
    )
  }

  // Render COMPOSER (create / edit / correct)
  const c = model.composer
  if (!c) {
    return null
  }

  const isCorrect = c.mode === 'correct'
  const headerTitle =
    c.mode === 'correct'
      ? 'Correct announcement'
      : c.mode === 'edit'
        ? 'Edit announcement'
        : 'New announcement'

  const primaryLabel = isCorrect
    ? 'Save'
    : c.timing === 'on_publish'
      ? 'Save draft'
      : c.timing === 'schedule'
        ? 'Schedule'
        : 'Publish'

  const primaryIntent: 'draft' | 'primary' = c.timing === 'on_publish' ? 'draft' : 'primary'

  const timingOptions: { value: TimingChoice; label: string }[] = [
    { value: 'now', label: 'Now' },
    { value: 'schedule', label: 'Schedule' },
  ]
  if (canHoldOnPublish(c.audienceMode, c.record)) {
    timingOptions.push({ value: 'on_publish', label: 'On publish' })
  }

  const countText = (() => {
    if (c.targets.length === 0) return null
    if (c.previewState === 'loading') return 'Checking recipients...'
    if (c.previewState === 'failed') return c.previewError
    if (c.previewState === 'loaded' && c.previewCounts) {
      if (c.audienceMode === 'staff') {
        return `${c.previewCounts.staff} staff`
      }
      const total = c.previewCounts.students + c.previewCounts.parents
      return `${total} recipients · ${c.previewCounts.students} students, ${c.previewCounts.parents} parents`
    }
    return null
  })()

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <platform.Header
        title={headerTitle}
        leading={{ title: 'Cancel', role: 'cancel', onPress: handleCancelComposer, disabled: c.submitting }}
        trailing={{
          title: primaryLabel,
          role: 'confirm',
          busy: c.submitting,
          disabled: c.submitting,
          onPress: () => void handleSubmitComposer(primaryIntent),
        }}
      />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(bottomInset, 16) + 24 }]}
        >
          {!!c.submitError && (
            <Notice icon="hugeicons-alert-02" title="Couldn't save" detail={c.submitError} tone="warning" />
          )}

          {!isCorrect && (
            <SectionCard title="Audience">
              <View style={styles.chipWrap}>
                {c.targets.map((t, idx) => (
                  <View key={`${t.kind}:${t.id ?? idx}`} style={[styles.chipRemovable, { backgroundColor: theme.fill }]}>
                    <Text variant="callout" numberOfLines={1} style={styles.chipLabel}>
                      {t.label}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${t.label}`}
                      hitSlop={6}
                      onPress={() => model.removeTarget(t.kind, t.id)}
                    >
                      <platform.Icon name="hugeicons-cancel-01" size={16} color={theme.muted} />
                    </Pressable>
                  </View>
                ))}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setAudienceQuery('')
                    setAudienceKind('all')
                    setRoute('audiencePicker')
                    void model.searchAudience('', null)
                  }}
                  style={[styles.addAudienceBtn, { backgroundColor: theme.soft }]}
                >
                  <platform.Icon name="hugeicons-add-01" size={16} color={theme.accentText} />
                  <Text variant="callout" color={theme.accentText}>
                    Add audience
                  </Text>
                </Pressable>
              </View>

              {c.audienceMode === 'students' && (
                <SegmentedControl
                  options={DELIVERY_OPTIONS}
                  value={c.delivery}
                  onChange={(d) => model.setComposerDelivery(d)}
                  accessibilityLabel="Send to"
                />
              )}

              {!!countText && (
                <Text
                  variant="caption"
                  color={c.previewState === 'failed' ? theme.danger : theme.muted}
                >
                  {countText}
                </Text>
              )}
            </SectionCard>
          )}

          <SectionCard title="Message">
            <TextInput
              value={c.title}
              onChangeText={(t) => model.setComposerTitle(t)}
              placeholder="Title"
              placeholderTextColor={theme.muted}
              maxLength={ANNOUNCEMENT_TITLE_MAX}
              editable={!c.submitting}
              style={[designType.title, styles.titleInput, { color: theme.text, borderBottomColor: theme.border }]}
            />
            <TextInput
              value={c.body}
              onChangeText={(b) => model.setComposerBody(b)}
              placeholder="Message"
              placeholderTextColor={theme.muted}
              maxLength={ANNOUNCEMENT_BODY_MAX}
              multiline
              textAlignVertical="top"
              editable={!c.submitting}
              style={[designType.body, styles.bodyInput, { color: theme.text }]}
            />
          </SectionCard>

          {!isCorrect && (
            <SectionCard title="Record">
              {c.record ? (
                <RecordCard
                  record={c.record}
                  platform={platform}
                  onRemove={() => model.removeRecord()}
                />
              ) : (
                <SecondaryButton
                  title="Attach record"
                  onPress={() => {
                    setRecordQuery('')
                    setRoute('recordPicker')
                    void model.searchRecords('', 'initial')
                  }}
                />
              )}
            </SectionCard>
          )}

          {!isCorrect && (
            <SectionCard title="Timing">
              <SegmentedControl
                options={timingOptions}
                value={c.timing}
                onChange={(t) => model.setTiming(t)}
                accessibilityLabel="Publication timing"
              />
              {c.timing === 'schedule' && (
                <View style={styles.scheduleRow}>
                  <View style={styles.scheduleField}>
                    <Text variant="label" color={theme.muted}>
                      Date (Cairo)
                    </Text>
                    <TextInput
                      value={c.cairoDate}
                      onChangeText={(d) => model.setCairoDateTime(d, c.cairoTime)}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={theme.muted}
                      style={[designType.callout, styles.dateInput, { color: theme.text, backgroundColor: theme.fill }]}
                    />
                  </View>
                  <View style={styles.scheduleField}>
                    <Text variant="label" color={theme.muted}>
                      Time (Cairo)
                    </Text>
                    <TextInput
                      value={c.cairoTime}
                      onChangeText={(t) => model.setCairoDateTime(c.cairoDate, t)}
                      placeholder="HH:MM"
                      placeholderTextColor={theme.muted}
                      style={[designType.callout, styles.dateInput, { color: theme.text, backgroundColor: theme.fill }]}
                    />
                  </View>
                </View>
              )}
            </SectionCard>
          )}

          <View style={styles.composerActions}>
            {!isCorrect && (
              <SecondaryButton
                title="Preview"
                disabled={c.submitting}
                onPress={() => setRoute('preview')}
              />
            )}
            {!isCorrect && c.timing !== 'on_publish' && (
              <SecondaryButton
                title="Save draft"
                disabled={c.submitting}
                onPress={() => void handleSubmitComposer('draft')}
              />
            )}
            <PrimaryButton
              title={c.submitting ? 'Saving...' : primaryLabel}
              disabled={c.submitting}
              onPress={() => void handleSubmitComposer(primaryIntent)}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  controlsBar: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center' },
  listContent: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 12, gap: 14 },
  showMoreWrap: { paddingVertical: 8 },
  detailActionBar: { alignItems: 'flex-end', paddingHorizontal: 16, paddingTop: 8 },
  morePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  detailCard: { gap: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardAuthorWrap: { flex: 1, minWidth: 0 },
  cardBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  chipRemovable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: '100%',
  },
  chipLabel: { flexShrink: 1 },
  addAudienceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  readGrid: { gap: 4 },
  reactorRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emojiInput: { padding: 12, borderRadius: 12, textAlign: 'center' },
  managerShortcuts: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  shortcutChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterScroll: { flexGrow: 0 },
  filterChipsRow: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleInput: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  bodyInput: { minHeight: 140, paddingTop: 8 },
  scheduleRow: { flexDirection: 'row', gap: 10 },
  scheduleField: { flex: 1, gap: 4 },
  dateInput: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  composerActions: { gap: 10, marginTop: 4 },
})
