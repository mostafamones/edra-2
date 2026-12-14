import { useState } from 'react'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { ConversationView } from './ConversationView.tsx'
import { CreateConcern } from './CreateConcern.tsx'
import { CreateModel, ThreadModel, type ConcernDeps } from './models.ts'
import type { ConversationRef } from './navigation.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset'>

/** A conversation route: its model lives as long as the route, in the academy selection it was opened in. */
export function ConversationRoute({ deps, conversation, platform }: { deps: ConcernDeps; conversation: ConversationRef; platform: Platform }) {
  const [model] = useState(() => new ThreadModel(deps, conversation.id, conversation.lastReadSeq))
  return <ConversationView model={model} title={conversation.name} direct={conversation.direct} pinned={conversation.pinned} userId={deps.userId} platform={platform} />
}

export function CreateRoute({ deps, onCreated, onCancel, platform }: {
  deps: ConcernDeps; onCreated: (conversation: ConversationRef) => void; onCancel: () => void; platform: Platform
}) {
  const [model] = useState(() => new CreateModel(deps))
  return <CreateConcern model={model} userId={deps.userId} platform={platform} onCancel={onCancel}
    onCreated={(id, title) => onCreated({ id, name: title, direct: false, pinned: false, lastReadSeq: -1 })} />
}
