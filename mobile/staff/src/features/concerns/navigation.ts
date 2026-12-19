import { Model } from '../../core/model.ts'

export type ConversationRef = Readonly<{ id: string; name: string; direct: boolean; pinned: boolean; lastReadSeq: number }>
export type ConcernRoute = Readonly<{ key: string; kind: 'conversation'; conversation: ConversationRef }> | Readonly<{ key: string; kind: 'create' | 'direct' }>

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
