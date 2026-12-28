import 'react-native-url-polyfill/auto' // supabase-js assigns URL.protocol, which RN's URL lacks
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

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
 */
export function createConcernLive(accessToken: () => Promise<string>): ConcernLive | null {
  // Public values inlined at bundle time (keep the reads literal).
  const url = process.env.EXPO_PUBLIC_EDRA_SUPABASE_URL
  const key = process.env.EXPO_PUBLIC_EDRA_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return null
  let client: SupabaseClient | null = null
  const db = () => (client ??= createClient(url, key, { accessToken }))

  return {
    join({ academyId, concernId, userId }, handlers) {
      const socket = db()
      let closed = false
      const channel = socket.channel(`concern:${academyId}:${concernId}:${userId}`, { config: { private: true } })
        .on('broadcast', { event: 'changed' }, ({ payload }) => {
          if (!closed) handlers.changed(typeof payload?.revision === 'number' ? payload.revision : null)
        })
        .on('broadcast', { event: 'participants' }, () => { if (!closed) handlers.refresh() })
        .on('broadcast', { event: 'links' }, () => { if (!closed) handlers.refresh() })
        .on('broadcast', { event: 'concern' }, () => { if (!closed) handlers.refresh() })
      void (async () => {
        try { await socket.realtime.setAuth() } catch { /* The status fallback still catches up. */ }
        if (closed) return
        channel.subscribe((state) => {
          if (closed) return
          if (state === 'SUBSCRIBED') handlers.status(true)
          else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') handlers.status(false)
        })
      })()
      return () => {
        closed = true
        void socket.removeChannel(channel)
      }
    },
  }
}
