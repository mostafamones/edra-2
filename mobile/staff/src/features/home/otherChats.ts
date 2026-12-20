import { ApiError, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'
import { decodeInbox, type Chat } from './api.ts'

export type OtherChatsDeps = Readonly<{
  api: Pick<ApiClient, 'get'>
  scope: AccountScope
  /** The inbox page for one academy. */
  path: (academyId: string) => string
  /** Scope-bound sign-out. */
  onUnauthenticated: () => void | Promise<void>
}>

/**
 * Private chats from the account's academies other than the selected one, for Home's chat row. Each academy's
 * inbox is read separately under its own membership; an academy that fails or refuses simply contributes nothing,
 * so these chats only ever add to the selected academy's list. Only the newest load commits.
 */
export class OtherChats extends Model {
  value: readonly Chat[] = []
  private readonly deps: OtherChatsDeps
  private generation = 0

  constructor(deps: OtherChatsDeps) {
    super()
    this.deps = deps
  }

  async load(context: AcademyContext | null, academyIds: readonly string[]): Promise<void> {
    const { api, scope, path } = this.deps
    const generation = ++this.generation
    const others = context ? academyIds.filter((id) => id !== context.academyId) : []
    if (!others.length) {
      if (this.value.length) {
        this.value = []
        this.changed()
      }
      return
    }
    let signedOut = false
    const lists = await Promise.all(others.map((academyId) =>
      api.get(path(academyId), { signal: scope.signal, structuredErrors: true, decode: (json) => decodeInbox(json, academyId) })
        .then((chats) => chats.filter((chat) => chat.direct), (error: unknown) => {
          if (error instanceof ApiError && error.kind === 'unauthenticated') signedOut = true
          return []
        })))
    if (generation !== this.generation || !scope.isActive) return
    if (signedOut) return void this.deps.onUnauthenticated()
    this.value = lists.flat()
    this.changed()
  }
}
