import { useEffect, useMemo, useRef, useState } from 'react'
import { Image, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PrimaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { MAX_ZOOM, MIN_ZOOM, clampOffset, cropRect, imageLayout, zoomOffset, type Point, type Size } from './crop.ts'

export type CropSource = Readonly<{ uri: string; width: number; height: number }>
export type CroppedImage = Readonly<{ uri: string; mime: string }>

const ZOOM_STEP = 0.25
/** The server keeps a 512 px square; a 512 px JPEG stays well under its 900 KB limit. */
const OUTPUT_SIZE = 512
const DIMMED = 'rgba(255,255,255,0.42)'

/** Crops with `expo-image-manipulator` (required lazily: a build without it never opens this modal). */
async function crop(source: CropSource, rect: ReturnType<typeof cropRect>): Promise<CroppedImage> {
  const { manipulateAsync, SaveFormat } = require('expo-image-manipulator') as typeof import('expo-image-manipulator')
  const result = await manipulateAsync(source.uri, [{ crop: rect }, { resize: { width: OUTPUT_SIZE, height: OUTPUT_SIZE } }], { compress: 0.85, format: SaveFormat.JPEG })
  return { uri: result.uri, mime: 'image/jpeg' }
}

/**
 * Full-screen square-in-circle crop, as the student app and the web: drag to move, − and + to zoom between 1× and
 * 3×, then Save uploads a 512 × 512 square.
 */
export function AvatarCropModal({ source, busy = false, error = null, onCancel, onConfirm }: {
  source: CropSource | null
  busy?: boolean
  error?: string | null
  onCancel: () => void
  onConfirm: (image: CroppedImage) => void
}) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const viewport = Math.max(200, Math.min(320, Math.round(Math.min(width - 48, height * 0.48))))

  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 })
  const [cropping, setCropping] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const imageRef = useRef<Size>({ width: 1, height: 1 })
  const zoomRef = useRef(MIN_ZOOM)
  const offsetRef = useRef<Point>({ x: 0, y: 0 })
  const startRef = useRef<Point>({ x: 0, y: 0 })
  const viewportRef = useRef(viewport)
  viewportRef.current = viewport

  useEffect(() => {
    if (!source) return
    imageRef.current = { width: Math.max(1, source.width), height: Math.max(1, source.height) }
    zoomRef.current = MIN_ZOOM
    offsetRef.current = { x: 0, y: 0 }
    setZoom(MIN_ZOOM)
    setOffset({ x: 0, y: 0 })
    setLocalError(null)
  }, [source])

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      startRef.current = offsetRef.current
    },
    onPanResponderMove: (_event, gesture) => {
      const next = clampOffset({ x: startRef.current.x + gesture.dx, y: startRef.current.y + gesture.dy }, imageRef.current, viewportRef.current, zoomRef.current)
      offsetRef.current = next
      setOffset(next)
    },
  }), [])

  const adjustZoom = (delta: number) => {
    const next = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current + delta)) * 100) / 100
    const nextOffset = zoomOffset(offsetRef.current, imageRef.current, viewport, zoomRef.current, next)
    zoomRef.current = next
    offsetRef.current = nextOffset
    setZoom(next)
    setOffset(nextOffset)
  }

  const working = busy || cropping
  const save = async () => {
    if (!source || working) return
    setCropping(true)
    setLocalError(null)
    try {
      onConfirm(await crop(source, cropRect(imageRef.current, viewport, zoomRef.current, offsetRef.current)))
    } catch {
      setLocalError("Couldn't prepare this photo. Try another one.")
    } finally {
      setCropping(false)
    }
  }

  const layout = source ? imageLayout({ width: Math.max(1, source.width), height: Math.max(1, source.height) }, viewport, zoom, offset) : null
  const message = localError ?? error

  return (
    <Modal visible={!!source} animationType="slide" presentationStyle="fullScreen" onRequestClose={working ? undefined : onCancel}>
      <View style={[styles.screen, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.header}>
          <Pressable onPress={onCancel} disabled={working} accessibilityRole="button" accessibilityLabel="Cancel" hitSlop={8}
            style={({ pressed }) => [styles.headerAction, { opacity: working ? 0.45 : pressed ? 0.65 : 1 }]}>
            <Text variant="title" color="#FFFFFF">Cancel</Text>
          </Pressable>
          <Text variant="section" color="#FFFFFF" accessibilityRole="header">Crop photo</Text>
          <View style={styles.headerAction} />
        </View>

        <View style={styles.stage}>
          <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel="Crop area"
            style={[styles.viewport, { width: viewport, height: viewport }]}>
            {source && layout && (
              <Image source={{ uri: source.uri }} resizeMode="cover" accessible={false}
                style={{ position: 'absolute', width: layout.width, height: layout.height, left: layout.left, top: layout.top }} />
            )}
            {/* Overlays, so the content box is exactly `viewport` as the crop geometry assumes. */}
            <View pointerEvents="none" style={styles.frame} />
            <View pointerEvents="none" style={styles.circle} />
          </View>

          <View style={styles.zoomRow}>
            <ZoomButton icon="minus-sign" label="Zoom out" disabled={working || zoom <= MIN_ZOOM} onPress={() => adjustZoom(-ZOOM_STEP)} />
            <View style={styles.track}>
              <View style={[styles.fill, { backgroundColor: theme.accent, width: `${Math.round(((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100)}%` }]} />
            </View>
            <ZoomButton icon="add-01" label="Zoom in" disabled={working || zoom >= MAX_ZOOM} onPress={() => adjustZoom(ZOOM_STEP)} />
          </View>

          {!!message && <Text variant="small" color="#FF8A80" style={styles.error} accessibilityLiveRegion="polite">{message}</Text>}
        </View>

        <View style={styles.footer}>
          <PrimaryButton title={working ? 'Saving…' : 'Save photo'} disabled={working} onPress={() => void save()} />
        </View>
      </View>
    </Modal>
  )
}

function ZoomButton({ icon, label, disabled, onPress }: { icon: string; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable hitSlop={4} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.zoomButton, { opacity: pressed ? 0.7 : 1 }]}>
      <FeatureIcon name={icon} size={18} color={disabled ? DIMMED : '#FFFFFF'} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000', paddingHorizontal: 20, justifyContent: 'space-between' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  headerAction: { minWidth: 64, minHeight: 44, justifyContent: 'center' },
  stage: { alignItems: 'center', gap: 24 },
  viewport: { overflow: 'hidden', borderRadius: 12, backgroundColor: '#111111' },
  frame: { ...StyleSheet.absoluteFill, borderWidth: 1, borderRadius: 12, borderColor: 'rgba(255,255,255,0.28)' },
  circle: { ...StyleSheet.absoluteFill, borderRadius: 999, borderWidth: 2, borderColor: 'rgba(255,255,255,0.92)' },
  zoomRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', maxWidth: 280 },
  zoomButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  error: { textAlign: 'center', maxWidth: 360 },
  footer: { width: '100%', maxWidth: 420, alignSelf: 'center' },
})
