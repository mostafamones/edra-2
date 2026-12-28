import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../../design/theme.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { Chat } from './api.ts'
import { NotificationsSheet, type NotificationsModel } from './notifications.tsx'

/**
 * The notifications bell for a page's top bar: a glass button with an unread dot that opens the same sheet as Home's.
 * Announcements open only after the sheet has gone, as on Home, so the two presentations never overlap.
 */
export function NotificationsBell({ model, academyId, announcementUnread, onOpenChat, onOpenAnnouncementInbox, diameter, platform }: {
  model: NotificationsModel
  academyId: string
  announcementUnread: number | null
  onOpenChat: (chat: Chat) => void
  onOpenAnnouncementInbox?: () => void
  diameter: number
  platform: Pick<SessionsPlatform, 'GlassButton' | 'Sheet' | 'Header'>
}) {
  const theme = useTheme()
  useModel(model)
  const [open, setOpen] = useState(false)
  const pendingAnnouncements = useRef(false)
  const totalUnread = model.unread + (announcementUnread ?? 0)
  const unread = totalUnread > 0
  return (
    <>
      <View accessible={false}>
        <platform.GlassButton icon="hugeicons-notification-02" accessibilityLabel={unread ? `Notifications, ${totalUnread} unread` : 'Notifications'}
          diameter={diameter} onPress={() => setOpen(true)} />
        {unread && <View pointerEvents="none" style={[styles.badge, { backgroundColor: theme.danger, borderColor: theme.canvas }]} />}
      </View>
      <platform.Sheet
        visible={open}
        onDismiss={() => {
          setOpen(false)
          if (pendingAnnouncements.current) {
            pendingAnnouncements.current = false
            onOpenAnnouncementInbox?.()
          }
        }}
      >
        {open && (
          <NotificationsSheet
            model={model}
            academyId={academyId}
            announcementUnread={announcementUnread ?? 0}
            onClose={() => setOpen(false)}
            onOpen={(chat) => { setOpen(false); onOpenChat(chat) }}
            onOpenAnnouncements={onOpenAnnouncementInbox ? () => {
              pendingAnnouncements.current = true
              setOpen(false)
            } : undefined}
            platform={platform}
          />
        )}
      </platform.Sheet>
    </>
  )
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', top: 5, end: 5, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
})
