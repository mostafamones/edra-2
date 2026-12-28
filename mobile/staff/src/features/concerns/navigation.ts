import { Model } from '../../core/model.ts'
import type { Person } from './api.ts'

export type ConversationRef = Readonly<{ id: string; name: string; direct: boolean; pinned: boolean; lastReadSeq: number; faces?: readonly Person[] }>
export type ConcernRoute = Readonly<{ key: string; kind: 'conversation'; conversation: ConversationRef }> | Readonly<{ key: string; kind: 'create' | 'direct' }>

/**
 * A Concerns route's stack options, known before its screen's code loads: composing is guarded (its own Cancel decides
 * leaving); a conversation keeps the back swipe on the leading edge (swipe-to-reply drags bubbles rightwards) and
 * scrolls under a transparent bar.
 */
export function concernRouteOptions(route: ConcernRoute): Readonly<{ guarded: boolean; edgeBack: boolean; overlayHeader: boolean }> {
  const conversation = route.kind === 'conversation'
  return { guarded: !conversation, edgeBack: conversation, overlayHeader: conversation }
}

/** The Concerns tab's stack for one academy selection (made again per selection). */
export class ConcernsNavigator extends Model {
  path: readonly ConcernRoute[] = []
  private next = 0

  open(conversation: ConversationRef) {
    this.path = [...this.path, { key: `c:${conversation.id}:${++this.next}`, kind: 'conversation', conversation }]
    this.changed()
  }

  openCreate() {
    this.path = [...this.path, { key: `new:${++this.next}`, kind: 'create' }]
    this.changed()
  }

  openDirect() {
    this.path = [...this.path, { key: `dm:${++this.next}`, kind: 'direct' }]
    this.changed()
  }

  /** Replaces the finished creation (a concern or a private chat) with its conversation. */
  replaceTop(conversation: ConversationRef) {
    this.path = [...this.path.slice(0, -1), { key: `c:${conversation.id}:${++this.next}`, kind: 'conversation', conversation }]
    this.changed()
  }

  pop = (length: number) => {
    if (length >= this.path.length) return
    this.path = this.path.slice(0, length)
    this.changed()
  }
}
