import type { SupabaseClient } from '@supabase/supabase-js'

/** Hints from a concern's private channel. They carry ids and revisions only; content comes from the change feed. */
export type ConcernLiveHandlers = Readonly<{
  /** Messages, edits, deletions or reactions committed; `revision` is the newest, when known. */
  changed(revision: number | null): void
  /** Participants, receipts, linked records or the concern's lifecycle changed. */
  refresh(): void
  /** Joined (`true`), or the channel failed or closed (`false`): catch up by polling until it is back. */
  status(live: boolean): void
}>

export type ConcernLive = Readonly<{
  /** Joins `concern:<academy>:<concern>:<user>` (authorized per recipient by the server); returns leave. */
  join(target: { academyId: string; concernId: string; userId: string }, handlers: ConcernLiveHandlers): () => void
}>

/**
 * Realtime for concern threads, as the web's `useConcernLive`: a Supabase client used only for its socket, signed with
 * the app's own session token (the native auth on iOS, the JS auth client elsewhere), so it holds no session itself.
 * Null when the public Supabase configuration is missing; threads then rely on catching up.
 * Lazily imports `@supabase/supabase-js` on first `join()` so iOS startup never pays to parse the full SDK.
 */
export function createConcernLive(accessToken: () => Promise<string>): ConcernLive | null {
  // Public values inlined at bundle time (keep the reads literal).
  const url = process.env.EXPO_PUBLIC_EDRA_SUPABASE_URL
  const key = process.env.EXPO_PUBLIC_EDRA_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return null
  let clientPromise: Promise<SupabaseClient> | null = null
  const db = () =>
    (clientPromise ??= Promise.all([
      import('react-native-url-polyfill/auto'),
      import('@supabase/supabase-js'),
    ]).then(([, { createClient }]) => createClient(url, key, { accessToken })))

  return {
    join({ academyId, concernId, userId }, handlers) {
      let closed = false
      let activeSocket: SupabaseClient | null = null
      let activeChannel: ReturnType<SupabaseClient['channel']> | null = null
      void (async () => {
        const socket = await db()
        if (closed) return
        activeSocket = socket
        const channel = socket.channel(`concern:${academyId}:${concernId}:${userId}`, { config: { private: true } })
          .on('broadcast', { event: 'changed' }, ({ payload }) => {
            if (!closed) handlers.changed(typeof payload?.revision === 'number' ? payload.revision : null)
          })
          .on('broadcast', { event: 'participants' }, () => { if (!closed) handlers.refresh() })
          .on('broadcast', { event: 'links' }, () => { if (!closed) handlers.refresh() })
          .on('broadcast', { event: 'concern' }, () => { if (!closed) handlers.refresh() })
        activeChannel = channel
        try { await socket.realtime.setAuth() } catch { /* The status fallback still catches up. */ }
        if (closed) { void socket.removeChannel(channel); return }
        channel.subscribe((state) => {
          if (closed) return
          if (state === 'SUBSCRIBED') handlers.status(true)
          else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') handlers.status(false)
        })
      })()
      return () => {
        closed = true
        if (activeSocket && activeChannel) void activeSocket.removeChannel(activeChannel)
      }
    },
  }
}
