import { useState, type ReactNode } from 'react'
import type { ConcernRecord } from '../records/index.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { ConversationView } from './ConversationView.tsx'
import { CreateConcern } from './CreateConcern.tsx'
import { CreateModel, DirectModel, ThreadModel, type ConcernDeps, type InboxModel } from './models.ts'
import type { ConcernsNavigator, ConversationRef } from './navigation.ts'
import { StartDirect } from './StartDirect.tsx'

type Platform = Pick<SessionsPlatform, 'Header' | 'Icon' | 'Sheet' | 'present' | 'useBottomInset' | 'openSettings'>

/** A conversation route: its model lives as long as the route, in the academy selection it was opened in. */
export function ConversationRoute({ deps, conversation, academyIcon, academyName, platform, onOpenRecord }: {
  deps: ConcernDeps; conversation: ConversationRef; academyIcon: string; academyName: string | null; platform: Platform
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const [model] = useState(
    () => new ThreadModel(deps, conversation.id, conversation.lastReadSeq, { formal: !conversation.direct && !conversation.pinned }),
  )
  return <ConversationView model={model} title={conversation.name} direct={conversation.direct} pinned={conversation.pinned} userId={deps.userId}
    academyIcon={academyIcon} academyName={academyName} platform={platform} onOpenRecord={onOpenRecord} />
}

export function CreateRoute({ deps, onCreated, onCancel, platform }: {
  deps: ConcernDeps; onCreated: (conversation: ConversationRef) => void; onCancel: () => void; platform: Platform
}) {
  const [model] = useState(() => new CreateModel(deps))
  const [recordSource] = useState(() => model.createRecordSource())
  return <CreateConcern model={model} userId={deps.userId} platform={platform} recordSource={recordSource} onCancel={onCancel}
    onCreated={(id, title) => onCreated({ id, name: title, direct: false, pinned: false, lastReadSeq: -1 })} />
}

/**
 * A new private chat: choose one staff member and write the first (text) message. The server answers with the
 * existing chat when there is one; `academyId` names the academy the chat belongs to.
 */
export function DirectRoute({ deps, onStarted, onCancel, platform }: {
  deps: ConcernDeps; onStarted: (conversation: ConversationRef, academyId: string) => void; onCancel: () => void; platform: Platform
}) {
  const [model] = useState(() => new DirectModel(deps))
  return <StartDirect model={model} userId={deps.userId} platform={platform} onCancel={onCancel}
    onStarted={(id, academyId, name) => onStarted({ id, name, direct: true, pinned: false, lastReadSeq: -1 }, academyId)} />
}

type StackRoutes = readonly Readonly<{ key: string; element: ReactNode; guarded?: boolean }>[]

/** The Concerns tab's pushed routes for one academy selection (conversations, a new concern, a new private chat). */
export function concernRoutes({ navigator, deps, inbox, academyIcon, academyName, platform, onOpenRecord }: {
  navigator: ConcernsNavigator; deps: ConcernDeps; inbox: InboxModel; academyIcon: string; academyName: string | null; platform: Platform
  onOpenRecord?: (record: ConcernRecord) => void
}): StackRoutes {
  return navigator.path.map((route, index) => ({
    key: route.key,
    guarded: route.kind !== 'conversation',
    element: route.kind === 'conversation'
      ? <ConversationRoute key={route.key} deps={deps} conversation={route.conversation} academyIcon={academyIcon} academyName={academyName} platform={platform} onOpenRecord={onOpenRecord} />
      : route.kind === 'create'
        ? <CreateRoute key={route.key} deps={deps} platform={platform} onCancel={() => navigator.pop(index)}
            onCreated={(conversation) => { navigator.replaceTop(conversation); void inbox.load() }} />
        : <DirectRoute key={route.key} deps={deps} platform={platform} onCancel={() => navigator.pop(index)}
            onStarted={(conversation, academyId) => {
              void inbox.load()
              if (academyId === deps.context.academyId) return navigator.replaceTop(conversation)
              // The pair already shares a private chat in another academy: the message went there.
              navigator.pop(index)
              platform.present({ style: 'alert', title: 'Message sent', message: `Your chat with ${conversation.name} is in another academy.`, actions: [{ title: 'OK', role: 'cancel' }] })
            }} />,
  }))
}

/** The Concerns title button: leaders choose a new concern or a private message; other staff start a message. */
export function ComposeButton({ diameter, canCreate, navigator, platform }: {
  diameter: number; canCreate: boolean; navigator: ConcernsNavigator; platform: Pick<SessionsPlatform, 'GlassButton' | 'present'>
}) {
  return (
    <platform.GlassButton icon="hugeicons-pencil-edit-02" accessibilityLabel={canCreate ? 'New' : 'New message'} diameter={diameter}
      onPress={() => canCreate
        ? platform.present({ style: 'actionSheet', title: 'New', actions: [
          { title: 'New concern', onPress: () => navigator.openCreate() },
          { title: 'New message', onPress: () => navigator.openDirect() },
          { title: 'Cancel', role: 'cancel' },
        ] })
        : navigator.openDirect()} />
  )
}
