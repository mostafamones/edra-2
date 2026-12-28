import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { InlineBone } from '../../../design/components.tsx'
import type { AddAttendeeModel } from '../attendees.ts'
import type { CodeCard, ScannerModel } from '../scanner.ts'
import { AddAttendeeScreen } from './AddAttendeeScreen.tsx'
import { useModel } from './hooks.ts'
import { Button, StudentCard } from './parts.tsx'
import type { SessionsPlatform } from './platform.ts'
import { type, useColors } from './theme.ts'

const NOTICE_MS = 2500

/**
 * Student-code scanner: the camera fills the screen (native torch and zoom controls where the device has them)
 * under the academy, session and check-in count. Recognizing a code writes nothing: every match shows the
 * student's identity, code and current status with Dismiss and Confirm, and only Confirm checks in.
 */
export function ScannerScreen({ academyName, sessionTitle, checkedIn, makeAttendees, onClose, platform, ...props }: {
  model: ScannerModel
  academyName: string
  sessionTitle: string
  /** "12 of 28 checked in" from the latest sheet; null until it loads. */
  checkedIn?: string | null
  /** Opens the explicit add-attendee search for a code that isn't on the roster. */
  makeAttendees?: (code: string) => AddAttendeeModel
  onClose: () => void
  platform: SessionsPlatform
}) {
  const model = useModel(props.model)
  const colors = useColors()
  const [access, setAccess] = useState<'granted' | 'denied' | null>(null)
  const [attendee, setAttendee] = useState<{ code: string; model: AddAttendeeModel } | null>(null)

  useEffect(() => {
    let live = true
    void platform.requestCameraAccess().then((result) => live && setAccess(result))
    return () => void (live = false)
  }, [platform])

  // The success notice is short-lived.
  useEffect(() => {
    if (!model.notice) return
    const timer = setTimeout(() => model.clearNotice(), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [model.notice])

  const blocked = model.blockedReason
  let camera
  if (blocked) {
    camera = <Message text={blocked} />
  } else if (access === 'granted') {
    camera = <platform.Camera style={StyleSheet.absoluteFill} onCodes={(codes) => model.recognized(codes)} />
  } else if (access === 'denied') {
    camera = (
      <View style={styles.center}>
        <platform.Icon name="hugeicons-camera-off-01" size={34} color="rgba(255,255,255,0.72)" />
        <Message text="Camera access is off. Allow it in Settings to scan student cards." />
        <Button title="Open Settings" prominent onPress={platform.openSettings} />
        {/* The roster's search marks students without the camera. */}
        <Button title="Find student manually" onPress={onClose} />
      </View>
    )
  } else {
    camera = <InlineBone width={36} height={36} radius={18} label="Starting camera" />
  }

  const state = model.state
  let card = null
  switch (state.kind) {
    case 'scanning':
      card = null
      break
    case 'awaitingDecision':
      card = <Decision model={model} card={state.card} canConfirm />
      break
    case 'submitting':
      card = <Decision model={model} card={state.attempt.card} busy />
      break
    case 'uncertain':
      card = <Decision model={model} card={state.attempt.card} status={state.message} canConfirm confirmTitle="Retry" />
      break
    case 'rejected':
      card = <Decision model={model} card={state.card} status={state.message} />
      break
    case 'notOnRoster': {
      const code = state.code
      card = (
        <View style={{ gap: 14 }}>
          <Text accessibilityLiveRegion="polite" style={[type.headline, { color: colors.label }]}>Code {code} isn't on this session's roster.</Text>
          <View style={styles.buttons}>
            <Button title="Dismiss" large onPress={() => model.dismiss()} />
            {model.canAddAttendee && makeAttendees && (
              <Button title="Find student" large prominent onPress={() => setAttendee({ code, model: makeAttendees(code) })}>
                <View style={styles.label}>
                  <platform.Icon name="hugeicons-user-add-01" size={20} color={colors.onAccent as string} />
                  <Text style={[type.headline, { color: colors.onAccent }]}>Find student</Text>
                </View>
              </Button>
            )}
          </View>
        </View>
      )
    }
  }

  const closeAttendee = () => {
    if (attendee) model.returnFromAdd(attendee.code)
    setAttendee(null)
  }

  return (
    <View style={styles.screen}>
      <platform.Header title="Scanner" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.viewfinder}>
        {camera}
        <View style={styles.caption} pointerEvents="none" accessible accessibilityRole="header"
          accessibilityLabel={[sessionTitle, academyName, checkedIn].filter(Boolean).join(', ')}>
          <Text numberOfLines={1} style={[type.headline, styles.light]}>{sessionTitle}</Text>
          <Text numberOfLines={1} style={[type.footnote, styles.dim]}>{[academyName, checkedIn].filter(Boolean).join(' · ')}</Text>
        </View>
        {model.notice && (
          <View style={styles.noticeSlot} pointerEvents="none">
            <View style={[styles.notice, { backgroundColor: colors.accent }]} accessibilityLiveRegion="polite">
              <Text style={[type.subheadline, { fontWeight: '500', color: colors.onAccent }]}>{model.notice}</Text>
            </View>
          </View>
        )}
        {card && (
          <ScrollView style={styles.cardSlot} contentContainerStyle={[styles.card, { backgroundColor: colors.background }]} bounces={false}>
            {card}
          </ScrollView>
        )}
      </View>
      <platform.Sheet visible={!!attendee} onDismiss={closeAttendee}>
        {attendee && <AddAttendeeScreen sessionTitle={sessionTitle} model={attendee.model} onClose={closeAttendee} platform={platform} />}
      </platform.Sheet>
    </View>
  )
}

function Message({ text }: { text: string }) {
  return <Text style={[type.body, styles.dim, { padding: 24 }]}>{text}</Text>
}

function Decision({ model, card, status, canConfirm, busy, confirmTitle = 'Confirm' }: {
  model: ScannerModel
  card: CodeCard
  status?: string
  canConfirm?: boolean
  busy?: boolean
  confirmTitle?: string
}) {
  const colors = useColors()
  return (
    <View style={{ gap: 14 }}>
      <StudentCard entry={card.entry} />
      {status && <Text accessibilityLiveRegion="polite" style={[type.footnote, { color: colors.red }]}>{status}</Text>}
      <View style={styles.buttons}>
        <Button title="Dismiss" large disabled={busy} onPress={() => model.dismiss()} />
        <Button title={confirmTitle} large prominent busy={busy} disabled={!canConfirm} onPress={() => void model.confirm()} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // The scanner is a dark full-screen surface in both appearances, like the system camera.
  screen: { flex: 1, backgroundColor: '#000000' },
  viewfinder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  caption: { position: 'absolute', top: 12, left: 16, right: 16, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.55)' },
  light: { color: '#FFFFFF', textAlign: 'center' },
  dim: { color: 'rgba(255,255,255,0.75)', textAlign: 'center' },
  cardSlot: { position: 'absolute', left: 12, right: 12, bottom: 24, maxHeight: '60%' },
  card: { padding: 16, borderRadius: 24, gap: 14 },
  center: { alignItems: 'center', gap: 12 },
  noticeSlot: { position: 'absolute', top: 84, left: 0, right: 0, alignItems: 'center', padding: 10 },
  notice: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  buttons: { flexDirection: 'row', gap: 12 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})
