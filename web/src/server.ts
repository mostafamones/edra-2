import defaultEntry, { createServerEntry } from '@tanstack/react-start/server-entry'
import { gateway } from './lib/server/gateway'

export { McpGrantStore } from './lib/mcp/grants'

type ScheduledContext = { waitUntil(promise: Promise<unknown>): void }
const MEDIA_CRON = '*/15 * * * *'

type PendingWorkFlags = {
  web_push?: boolean
  staff_push?: boolean
  student_push?: boolean
  announcements?: boolean
  parent_messages?: boolean
}

async function probePendingBackgroundWork(): Promise<PendingWorkFlags | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  try {
    const [{ createClient }, { publicEnv }] = await Promise.all([
      import('@supabase/supabase-js'),
      import('./lib/env/public'),
    ])
    if (!publicEnv.supabaseUrl) return null
    const db = createClient(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await db.rpc('check_pending_background_work')
    if (error || !data || typeof data !== 'object') return null
    return data as PendingWorkFlags
  } catch {
    return null
  }
}

async function runMinuteTick() {
  // Collapse idle 1-minute cron ticks from 5-6 empty claim RPCs down to 1 lightweight EXISTS probe.
  // Fails safe (runs every queue) if the probe RPC is unavailable or errors.
  const pending = await probePendingBackgroundWork()
  const runWebPush = pending === null || pending.web_push === true
  const runStaffPush = pending === null || pending.staff_push === true
  const runAnnouncements = pending === null || pending.announcements === true
  const runParentMessages = pending === null || pending.parent_messages === true
  const hasQueuedStudentPush = pending === null || pending.student_push === true

  await Promise.all([
    (runWebPush || runStaffPush)
      ? import('./modules/notifications/server').then(async (notifications) => {
          if (runWebPush && runStaffPush) return notifications.runNotificationDispatch()
          if (runWebPush) return import('./modules/notifications/dispatch.server').then(m => m.runNotificationDispatch())
          return import('./modules/notifications/staff-dispatch.server').then(m => m.runStaffNotificationDispatch())
        })
      : Promise.resolve(0),
    Promise.all([
      import('./modules/notifications/student-dispatch.server').then(studentPush => studentPush.runStudentNotificationSchedule()),
      runAnnouncements
        ? import('./modules/announcements/scheduled.server').then(announcements => announcements.runAnnouncementSchedule())
        : Promise.resolve(0),
    ]).then(([due]) => {
      const generated = due && typeof due === 'object' && 'summary' in due ? due.summary.total > 0 : true
      if (hasQueuedStudentPush || generated || runAnnouncements) {
        return import('./modules/notifications/student-dispatch.server').then(studentPush => studentPush.runStudentNotificationDispatch())
      }
      return 0
    }),
    runParentMessages
      ? import('./modules/family/dispatch.server').then(family => family.runParentMessageDispatch())
      : Promise.resolve(0),
  ])
}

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
    else context.waitUntil(runMinuteTick())
  },
}

export default worker
