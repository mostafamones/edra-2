// Local Concerns preview: the shipping inbox and conversation components over the in-memory fixture backend. Not
// reachable from the app (`index.ts` never imports it); Metro serves it only when started with `preview/index.ts` as
// the entry (see preview/README.md). There is no sign-in, no API client and no network path for Concerns data.
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { Platform, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AccountScope } from '../../src/core/ownership.ts'
import { useBrandFonts } from '../../src/design/fonts'
import { useTheme } from '../../src/design/theme'
import { ConcernsScreen } from '../../src/features/concerns/ConcernsScreen.tsx'
import { InboxModel, SearchModel, type ConcernDeps } from '../../src/features/concerns/models.ts'
import { ConcernsNavigator } from '../../src/features/concerns/navigation.ts'
import { ConversationRoute, CreateRoute } from '../../src/features/concerns/routes.tsx'
import { appChrome, featureChrome } from '../../src/navigation'
import { fixtureBackend } from './backend.ts'
import { FIXTURE_ACADEMY, PEOPLE } from './fixtures.ts'

const NO_ROUTES: never[] = []

/** Not cryptographic: ids for in-memory fixture writes only. */
const fixtureId = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

export default function ConcernsPreview() {
  const theme = useTheme()
  const fonts = useBrandFonts()
  if (!fonts) return null
  const base = theme.dark ? DarkTheme : DefaultTheme
  const navigationTheme = Platform.OS === 'ios' ? base : {
    ...base, colors: { ...base.colors, primary: theme.accentText, background: theme.canvas, card: theme.canvas, text: theme.text, border: theme.border, notification: theme.danger },
  }
  return (
    <SafeAreaProvider>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <NavigationContainer theme={navigationTheme}>
        <Preview />
      </NavigationContainer>
    </SafeAreaProvider>
  )
}

function Preview() {
  const chrome = appChrome
  const platform = featureChrome.sessions
  const [deps] = useState<ConcernDeps>(() => ({
    api: fixtureBackend(),
    scope: new AccountScope(),
    context: { academyId: FIXTURE_ACADEMY, epoch: 1 },
    isCurrent: () => true,
    onUnauthenticated: () => {},
    onForbidden: () => {},
    newId: fixtureId,
    userId: PEOPLE.me.user_id,
  }))
  const navigator = useMemo(() => new ConcernsNavigator(), [])
  useSyncExternalStore(navigator.subscribe, () => navigator.version)
  const [models] = useState(() => ({ inbox: new InboxModel(deps), search: new SearchModel(deps) }))
  const root = (
    <View style={{ flex: 1 }}>
      <chrome.PageHeader title="Concerns" subtitle="Fixture preview"
        trailing={(diameter) => <platform.GlassButton icon="hugeicons-pencil-edit-02" accessibilityLabel="New concern" diameter={diameter} onPress={() => navigator.openCreate()} />} />
      <ConcernsScreen inbox={models.inbox} search={models.search} userId={deps.userId} academyIcon="hugeicons-code" platform={platform}
        onOpen={(row) => navigator.open({ id: row.id, name: row.name, direct: row.direct, pinned: row.pinned, lastReadSeq: row.lastReadSeq })} />
    </View>
  )
  return (
    <chrome.Tabs selected="concerns" onSelect={() => {}} tabs={[{
      key: 'concerns', title: 'Concerns', icon: 'hugeicons-bubble-chat',
      content: (
        <chrome.Stack root={root}
          routes={navigator.path.length ? navigator.path.map((route, index) => ({
            key: route.key,
            guarded: route.kind === 'create',
            element: route.kind === 'conversation'
              ? <ConversationRoute key={route.key} deps={deps} conversation={route.conversation} platform={platform} />
              : <CreateRoute key={route.key} deps={deps} platform={platform} onCancel={() => navigator.pop(index)}
                  onCreated={(conversation) => { navigator.replaceTop(conversation); void models.inbox.load() }} />,
          })) : NO_ROUTES}
          onPop={(length) => { navigator.pop(length); void models.inbox.load() }} />
      ),
    }]} />
  )
}
