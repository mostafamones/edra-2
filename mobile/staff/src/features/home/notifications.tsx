import { useEffect } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Bone, BoneLine, CenterState, Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_BOTTOM_EDGE_BASE, SHEET_TOP_EDGE, sheetBottomEdge } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { Chat } from './api.ts'
import { notificationPreview, type AppNotification, type NotificationsModel } from './notificationsModel.ts'

export { decodeNotifications, notificationPreview, NotificationsModel, type AppNotification, type NotificationMedia, type NotificationsDeps } from './notificationsModel.ts'

const WHAT: Record<string, string> = {
  concern_added: 'Added you', concern_message: 'New message', concern_mention: 'Mentioned you', concern_settled: 'Settled', concern_reopened: 'Reopened',
}

/** The bell's sheet: newest notifications; opening one opens its concern. */
export function NotificationsSheet({ model, academyId, announcementUnread = 0, onOpen, onOpenAnnouncements, onClose, platform }: {
  model: NotificationsModel
  academyId: string
  announcementUnread?: number
  onOpen: (chat: Chat) => void
  onOpenAnnouncements?: () => void
  onClose: () => void
  platform: Pick<SessionsPlatform, 'Header'>
}) {
  const theme = useTheme()
  const { bottom } = useSafeAreaInsets()
  useModel(model)
  useEffect(() => void model.load(), [model])
  const open = (item: AppNotification) =>
    // A concern opened from a notification; the conversation reads everything else from the server.
    onOpen({ id: item.concernId, academyId, title: item.concernTitle, direct: false, pinned: false, unread: 0, unreadMentions: 0, updatedAt: item.createdAt, participants: [] } as unknown as Chat)
  const showAnnouncementsRow = announcementUnread > 0 && !!onOpenAnnouncements
  const announcementRow = showAnnouncementsRow ? (
    <Pressable key="announcements-unread" accessibilityRole="button" onPress={onOpenAnnouncements}
      accessibilityLabel={`Announcements, ${announcementUnread} unread`}
      style={({ pressed }) => [styles.row, { borderColor: theme.border }, pressed && { backgroundColor: theme.fill }]}>
      <View style={[styles.dot, { backgroundColor: theme.accent }]} />
      <View style={styles.text}>
        <Text variant="title" numberOfLines={1}>Announcements</Text>
        <Text variant="small" color={theme.muted} numberOfLines={1}>{`${announcementUnread} unread`}</Text>
      </View>
      <FeatureIcon name="chevron-right" size={16} color={theme.muted} />
    </Pressable>
  ) : null
  let body
  if (model.state === 'failed' && !model.items.length && !showAnnouncementsRow) body = <Notice icon="cloud-off" title="Couldn't load notifications" action="Retry" onAction={() => void model.load()} />
  else if (model.state === 'loading' && !model.items.length && !showAnnouncementsRow) body = <NotificationsSkeleton />
  else if (!model.items.length && !showAnnouncementsRow) body = <CenterState icon="inbox-check" title="You’re all caught up" />
  else {
    body = (
      <>
        {announcementRow}
        {model.items.map((item) => {
          const preview = notificationPreview(item)
          return (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => open(item)}
              accessibilityLabel={[item.concernTitle, WHAT[item.kind] ?? 'Update', item.actorName, preview, item.read ? null : 'Unread'].filter(Boolean).join(', ')}
              style={({ pressed }) => [styles.row, { borderColor: theme.border }, pressed && { backgroundColor: theme.fill }]}>
              <View style={[styles.dot, { backgroundColor: item.read ? 'transparent' : theme.accent }]} />
              <View style={styles.text}>
                <Text variant="title" numberOfLines={1}>{item.concernTitle}</Text>
                <Text variant="small" color={theme.muted} numberOfLines={2}>{[WHAT[item.kind] ?? 'Update', item.actorName, preview].filter(Boolean).join(' · ')}</Text>
              </View>
              <FeatureIcon name="chevron-right" size={16} color={theme.muted} />
            </Pressable>
          )
        })}
      </>
    )
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Notifications" leading={{ title: 'Close', role: 'cancel', onPress: onClose }}
        trailing={model.unread ? { title: 'Mark all read', onPress: () => void model.markAllRead() } : undefined} />
      <View style={styles.scrollWrap}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + SHEET_BOTTOM_EDGE_BASE }]}>
          {model.error && model.items.length > 0 && (
            <Notice icon="wifi-off-01" title={model.error} action="Retry"
              onAction={() => void (model.error === "Couldn't mark notifications read" ? model.markAllRead() : model.load())} />
          )}
          {body}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} homeEdge={false} />
        <ScrollEdge edge="bottom" height={sheetBottomEdge(bottom, SHEET_BOTTOM_EDGE_BASE)} />
      </View>
    </View>
  )
}

const NOTIFICATION_WIDTHS = ['66%', '52%', '74%', '58%'] as const

/** Matches notification cards: unread dot, title + preview lines, and trailing chevron. */
function NotificationsSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading notifications" style={styles.skeletonList}>
      {NOTIFICATION_WIDTHS.map((titleWidth, i) => (
        <View key={i} style={[styles.row, { borderColor: theme.border }]}>
          <Bone style={styles.skeletonDot} />
          <View style={styles.text}>
            <BoneLine height={20} size={13} width={titleWidth} />
            <BoneLine height={18} size={11} width={i % 2 === 0 ? '82%' : '62%'} />
          </View>
          <Bone style={styles.skeletonChevron} />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  scrollWrap: { flex: 1 },
  content: { padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  skeletonList: { gap: 8 },
  skeletonDot: { width: 8, height: 8, borderRadius: 4 },
  skeletonChevron: { width: 10, height: 14, borderRadius: 4 },
})
