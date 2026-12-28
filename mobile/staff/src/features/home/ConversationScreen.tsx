import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { Bone, InlineBone } from '../../design/components.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { Unavailable } from '../sessions/screens/parts.tsx'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useColors } from '../sessions/screens/theme.ts'
import type { Message } from './api.ts'
import type { ConversationModel } from './conversation.ts'
import { useHomePalette } from './palette.ts'
import { clockTime } from '../../core/clock.ts'

type Props = { model: ConversationModel; title: string; direct: boolean; userId: string; platform: Pick<SessionsPlatform, 'Header' | 'useBottomInset'> }

const MAX_LENGTH = 4000

/**
 * A concern or private chat opened from Home: its newest messages (earlier pages on request), read receipts and
 * plain text replies. Attachments, reactions, edits and lifecycle actions stay on the web for now.
 */
export function ConversationScreen({ model, title, direct, userId, platform }: Props) {
  const colors = useColors()
  const palette = useHomePalette()
  const bottom = platform.useBottomInset()
  useModel(model)
  const [draft, setDraft] = useState('')
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  useEffect(() => void model.load(), [model])
  // A definitively refused message comes back to the composer once.
  useEffect(() => {
    if (model.returned === null) return
    setDraft((current) => current || model.returned!)
    model.returned = null
  })

  const { state, messages } = model
  const pending = model.outgoing
  const send = async () => {
    if (await model.send(draft)) setDraft('')
  }

  let body
  if (state.kind === 'failed') body = <Unavailable title="Couldn't load messages" message={state.message} action="Retry" onAction={() => void model.load()} />
  else if (state.kind === 'loading') body = <ThreadSkeleton />
  else {
    body = (
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={styles.thread}
        keyboardDismissMode="interactive"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      >
        {model.hasMore && (
          <Pressable accessibilityRole="button" onPress={() => void model.loadEarlier()} disabled={model.loadingEarlier} style={styles.earlier}>
            {model.loadingEarlier ? <InlineBone width={120} height={14} radius={7} label="Loading earlier messages" /> : <Text style={[styles.small, { color: palette.green, fontWeight: '600' }]}>Load earlier messages</Text>}
          </Pressable>
        )}
        {!messages.length && !pending && <Text style={[styles.small, styles.empty, { color: colors.secondary }]}>No messages yet</Text>}
        {messages.map((message, i) => (
          <Bubble key={message.id} message={message} own={message.authorId === userId} showAuthor={!direct && messages[i - 1]?.authorId !== message.authorId} />
        ))}
        {pending && !messages.some((m) => m.id === pending.messageId) && (
          <View style={[styles.bubble, styles.own, { backgroundColor: palette.softGreen, opacity: 0.6 }]}>
            <Text style={[styles.body, { color: colors.label }]}>{pending.body}</Text>
          </View>
        )}
      </ScrollView>
    )
  }

  const canSend = !model.sending && !pending && draft.trim().length > 0 && state.kind === 'loaded'
  return (
    <>
      <platform.Header title={title} />
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
        {model.sendError && (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Text style={[styles.small, styles.flex, { color: colors.red }]}>{model.sendError.message}</Text>
            {model.sendError.uncertain && pending && (
              <>
                <Pressable accessibilityRole="button" hitSlop={6} onPress={() => void model.send()} disabled={model.sending}>
                  <Text style={[styles.small, { color: palette.green, fontWeight: '600' }]}>Retry</Text>
                </Pressable>
                <Pressable accessibilityRole="button" hitSlop={6} onPress={() => model.discardOutgoing()} disabled={model.sending}>
                  <Text style={[styles.small, { color: colors.secondary, fontWeight: '600' }]}>Discard</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
        <View style={[styles.composer, { paddingBottom: bottom + 8, borderTopColor: colors.separator }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message"
            placeholderTextColor={colors.secondary as string}
            accessibilityLabel="Message"
            multiline
            maxLength={MAX_LENGTH}
            editable={!model.sending}
            style={[styles.input, { color: colors.label, backgroundColor: colors.fill }]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !canSend }} disabled={!canSend}
            onPress={() => void send()} style={[styles.send, { backgroundColor: palette.green }, !canSend && styles.disabled]}>
            {model.sending ? <Bone style={styles.sendBone} /> : <View style={styles.up}><FeatureIcon name="arrow-up-right-01" size={20} color="#FFFFFF" /></View>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </>
  )
}

const time = (iso: string) => clockTime(iso)

/** Alternating bubble placeholders matching the conversation thread. */
function ThreadSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading messages" style={styles.skeletonThread}>
      <Bone style={{ alignSelf: 'center', width: 72, height: 12, borderRadius: 6, marginBottom: 6 }} />
      <Bone style={{ alignSelf: 'flex-start', width: '68%', height: 52, borderRadius: 18 }} />
      <Bone style={{ alignSelf: 'flex-start', width: '48%', height: 38, borderRadius: 18 }} />
      <Bone style={{ alignSelf: 'flex-end', width: '62%', height: 42, borderRadius: 18, borderBottomRightRadius: 6, marginTop: 6 }} />
      <Bone style={{ alignSelf: 'flex-start', width: '72%', height: 58, borderRadius: 18, marginTop: 6 }} />
      <Bone style={{ alignSelf: 'flex-end', width: '46%', height: 38, borderRadius: 18, borderBottomRightRadius: 6, marginTop: 6 }} />
    </View>
  )
}

function Bubble({ message, own, showAuthor }: { message: Message; own: boolean; showAuthor: boolean }) {
  const colors = useColors()
  const palette = useHomePalette()
  const text = message.deleted ? 'Message deleted' : message.body
  const media = !message.deleted && message.media ? (message.media === 'voice' ? 'Voice message' : 'Attachment') : null
  return (
    <View style={[styles.message, own ? styles.ownColumn : styles.otherColumn]}>
      {showAuthor && !own && <Text style={[styles.author, { color: colors.secondary }]}>{message.authorName ?? 'Staff'}</Text>}
      <View style={[styles.bubble, own ? styles.own : null, { backgroundColor: own ? palette.softGreen : colors.fill }]}>
        {!!text && <Text style={[styles.body, { color: message.deleted ? colors.secondary : colors.label }, message.deleted && styles.italic]}>{text}</Text>}
        {media && <Text style={[styles.small, { color: colors.secondary }]}>{media}</Text>}
        <Text style={[styles.time, { color: colors.secondary }]}>{time(message.createdAt)}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  thread: { padding: 16, gap: 6 },
  skeletonThread: { flex: 1, padding: 16, gap: 10 },
  earlier: { alignSelf: 'center', paddingVertical: 8, minHeight: 36 },
  empty: { textAlign: 'center', marginTop: 24 },
  message: { gap: 2, maxWidth: '82%' },
  ownColumn: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  otherColumn: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  author: { fontSize: 12, fontWeight: '600', marginTop: 6, marginHorizontal: 12 },
  bubble: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  own: { alignSelf: 'flex-end' },
  body: { fontSize: 16, lineHeight: 21 },
  italic: { fontStyle: 'italic' },
  time: { fontSize: 11, alignSelf: 'flex-end' },
  small: { fontSize: 13, lineHeight: 17 },
  flex: { flex: 1 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 38, maxHeight: 140, borderRadius: 19, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 9, fontSize: 16 },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  sendBone: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#FFFFFF' },
  up: { transform: [{ rotate: '-45deg' }] },
  disabled: { opacity: 0.4 },
})
