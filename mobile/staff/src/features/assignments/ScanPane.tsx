import { useEffect, useState } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { CenterState, InlineBone, Notice } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { AssessmentPlatform } from './platform.ts'
import type { WorkspaceSurface } from './surface.ts'
import { useModel } from './ui.tsx'

/**
 * The Scan tab (AssignmentScanView.swift): one recognized code opens that student's marking sheet, for an
 * assignment or an exam. Suppression lives in the workspace's ScanFilter, so it survives this view being recreated.
 */
export function ScanPane({ model, platform }: { model: WorkspaceSurface; platform: AssessmentPlatform }) {
  useModel(model)
  const theme = useTheme()
  const [access, setAccess] = useState<'granted' | 'denied' | null>(null)
  useEffect(() => {
    let live = true
    void platform.requestCameraPermission().then((a) => live && setAccess(a))
    return () => {
      live = false
    }
  }, [platform])

  return (
    // Air between the preview and the tab bar.
    <View style={[styles.page, { backgroundColor: theme.canvas }]}>
      <View style={[styles.camera, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {access === 'granted' ? (
          // The model pauses recognition while a lookup or sheet is open and plays the haptics.
          <platform.Camera style={StyleSheet.absoluteFill} onCodes={(codes) => void model.scanned(codes)} />
        ) : access === 'denied' ? (
          <CenterState icon="camera-off-01" warn title="Camera access is off" primary={{ title: 'Open Settings', onPress: () => void Linking.openSettings() }} />
        ) : (
          <InlineBone width={44} height={44} radius={22} label="Preparing camera" />
        )}
      </View>
      {(model.isLookingUp || model.lookupError !== null) && (
        <View style={styles.status}>
          {model.isLookingUp ? (
            <InlineBone width={96} height={12} radius={6} label="Looking up student" />
          ) : model.lookupError !== null ? (
            <Notice icon="alert-02" tone="warning" title={model.lookupError} />
          ) : null}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  camera: { flex: 1, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  status: { alignItems: 'stretch' },
})
