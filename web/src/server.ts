import defaultEntry, { createServerEntry } from '@tanstack/react-start/server-entry'
import { gateway } from './lib/server/gateway'

export { McpGrantStore } from './lib/mcp/grants'

type ScheduledContext = { waitUntil(promise: Promise<unknown>): void }
const MEDIA_CRON = '*/15 * * * *'

const worker = {
  ...createServerEntry({
    fetch(request, options) { return gateway(request, forwarded => Promise.resolve(defaultEntry.fetch(forwarded, options))) },
  }),
  // Cron Triggers (wrangler.jsonc): bounded trusted work that must not wait for user traffic.
  // Every minute: notification push retries and anything a post-command dispatch missed, parent WhatsApp messages and
  // due scheduled announcements, each independent of the others.
  scheduled(controller: { cron: string }, _env: unknown, context: ScheduledContext) {
    if (controller.cron === MEDIA_CRON) {
      context.waitUntil(import('./modules/concerns/media.server').then(media => media.runConcernMediaMaintenance()))
      // Academy-owned WhatsApp accounts: connection and chosen-template checks (daily, hourly while paused).
      context.waitUntil(import('./modules/family/dispatch.server').then(family => family.runParentSenderChecks()))
    }
    else {
      context.waitUntil(import('./modules/notifications/server').then(notifications => notifications.runNotificationDispatch()))
      context.waitUntil(
        import('./modules/notifications/student-dispatch.server').then(async studentPush => {
          await studentPush.runStudentNotificationSchedule()
          await studentPush.runStudentNotificationDispatch()
        }),
      )
      context.waitUntil(import('./modules/family/dispatch.server').then(family => family.runParentMessageDispatch()))
      context.waitUntil(
        import('./modules/announcements/scheduled.server').then(async announcements => {
          const result = await announcements.runAnnouncementSchedule()
          if (result.published > 0) {
            const studentPush = await import('./modules/notifications/student-dispatch.server')
            await studentPush.runStudentNotificationDispatch()
          }
        }),
      )
    }
  },
}

export default worker
