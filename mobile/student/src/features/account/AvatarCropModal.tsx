import { SaveFormat, manipulateAsync } from "expo-image-manipulator";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Icon, InlineFeedback, LAYOUT, RADII, SPACING, Text, useTheme } from "../../design/index.ts";
import { MAX_ZOOM, MIN_ZOOM, clampOffset, cropRect, imageLayout, zoomOffset, type Point, type Size } from "./crop.ts";

export type CropSource = Readonly<{
  uri: string;
  width: number;
  height: number;
}>;

export type CroppedResult = Readonly<{
  uri: string;
  mime: string;
}>;

const ZOOM_STEP = 0.25;
const OUTPUT_SIZE = 512;
/** Disabled zoom glyph: dimmed but still legible on the dark circle (the circle itself stays visible). */
const DISABLED_GLYPH = "rgba(255,255,255,0.42)";

/**
 * Full-screen square-in-circle avatar crop modal matching the web Discord-style crop geometry.
 * Drag to reposition, use `-`/`+` to zoom between 1× and 3×. Saves a 512×512 square image with
 * intact corners (server re-encodes to 512px WebP and strips metadata).
 */
export function AvatarCropModal({
  source,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}: {
  source: CropSource | null;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (cropped: CroppedResult) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const viewport = Math.max(200, Math.min(320, Math.round(Math.min(screenWidth - SPACING.xl * 2, screenHeight * 0.48))));

  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [cropping, setCropping] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const imageRef = useRef<Size>({ width: 1, height: 1 });
  const zoomRef = useRef(MIN_ZOOM);
  const offsetRef = useRef<Point>({ x: 0, y: 0 });
  const startOffsetRef = useRef<Point>({ x: 0, y: 0 });
  const viewportRef = useRef(viewport);

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useEffect(() => {
    if (!source) return;
    imageRef.current = { width: Math.max(1, source.width), height: Math.max(1, source.height) };
    zoomRef.current = MIN_ZOOM;
    offsetRef.current = { x: 0, y: 0 };
    setZoom(MIN_ZOOM);
    setOffset({ x: 0, y: 0 });
    setLocalError(null);
  }, [source]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startOffsetRef.current = offsetRef.current;
        },
        onPanResponderMove: (_evt, gesture) => {
          const next = clampOffset(
            { x: startOffsetRef.current.x + gesture.dx, y: startOffsetRef.current.y + gesture.dy },
            imageRef.current,
            viewportRef.current,
            zoomRef.current,
          );
          offsetRef.current = next;
          setOffset(next);
        },
      }),
    [],
  );

  const adjustZoom = (delta: number) => {
    const nextZoom = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current + delta)) * 100) / 100;
    const nextOffset = zoomOffset(offsetRef.current, imageRef.current, viewport, zoomRef.current, nextZoom);
    zoomRef.current = nextZoom;
    offsetRef.current = nextOffset;
    setZoom(nextZoom);
    setOffset(nextOffset);
  };

  const handleSave = async () => {
    if (!source || busy || cropping) return;
    setCropping(true);
    setLocalError(null);
    try {
      const rect = cropRect(imageRef.current, viewport, zoomRef.current, offsetRef.current);
      const result = await manipulateAsync(
        source.uri,
        [{ crop: rect }, { resize: { width: OUTPUT_SIZE, height: OUTPUT_SIZE } }],
        { compress: 0.85, format: SaveFormat.JPEG },
      );
      onConfirm({ uri: result.uri, mime: "image/jpeg" });
    } catch {
      setLocalError("Couldn’t prepare this image. Try choosing another photo.");
    } finally {
      setCropping(false);
    }
  };

  const layout = source ? imageLayout({ width: Math.max(1, source.width), height: Math.max(1, source.height) }, viewport, zoom, offset) : null;
  const working = busy || cropping;

  return (
    <Modal visible={Boolean(source)} animationType="slide" presentationStyle="fullScreen" onRequestClose={working ? undefined : onCancel}>
      <View
        style={[
          styles.screen,
          {
            backgroundColor: "#000000",
            paddingTop: insets.top + SPACING.md,
            paddingBottom: insets.bottom + SPACING.lg,
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={onCancel}
            disabled={working}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={({ pressed }) => [styles.headerAction, { opacity: working ? 0.45 : pressed ? 0.65 : 1 }]}
          >
            <Text variant="bodyStrong" style={{ color: "#FFFFFF" }}>
              Cancel
            </Text>
          </Pressable>
          <Text variant="section" style={{ color: "#FFFFFF" }}>
            Crop photo
          </Text>
          <View style={styles.headerAction} />
        </View>

        <View style={styles.stage}>
          <View
            {...panResponder.panHandlers}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Crop area. Drag to reposition the photo."
            style={[styles.viewport, { width: viewport, height: viewport }]}
          >
            {source && layout ? (
              <Image
                source={{ uri: source.uri }}
                resizeMode="cover"
                accessible={false}
                style={{
                  position: "absolute",
                  width: layout.width,
                  height: layout.height,
                  left: layout.left,
                  top: layout.top,
                }}
              />
            ) : null}
            {/* The frame is an overlay so the content box is exactly `viewport`, matching the crop geometry. */}
            <View pointerEvents="none" style={styles.frame} />
            <View pointerEvents="none" style={styles.circleGuide} />
          </View>

          <View style={styles.zoomRow}>
            <Pressable
              hitSlop={4}
              onPress={() => adjustZoom(-ZOOM_STEP)}
              disabled={working || zoom <= MIN_ZOOM}
              accessibilityRole="button"
              accessibilityLabel="Zoom out"
              accessibilityState={{ disabled: working || zoom <= MIN_ZOOM }}
              style={({ pressed }) => [
                styles.zoomButton,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Icon name="minus-sign" size={18} color={working || zoom <= MIN_ZOOM ? DISABLED_GLYPH : "#FFFFFF"} />
            </Pressable>
            <View style={styles.zoomTrack}>
              <View
                style={[
                  styles.zoomFill,
                  {
                    backgroundColor: colors.primary,
                    width: `${Math.round(((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100)}%`,
                  },
                ]}
              />
            </View>
            <Pressable
              hitSlop={4}
              onPress={() => adjustZoom(ZOOM_STEP)}
              disabled={working || zoom >= MAX_ZOOM}
              accessibilityRole="button"
              accessibilityLabel="Zoom in"
              accessibilityState={{ disabled: working || zoom >= MAX_ZOOM }}
              style={({ pressed }) => [
                styles.zoomButton,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Icon name="add-01" size={18} color={working || zoom >= MAX_ZOOM ? DISABLED_GLYPH : "#FFFFFF"} />
            </Pressable>
          </View>

          {localError || error ? (
            <View style={styles.errorWrap}>
              <InlineFeedback tone="danger" title={localError ?? error ?? ""} />
            </View>
          ) : null}
        </View>

        <View style={styles.footer}>
          <Button label={working ? "Saving…" : "Save photo"} fullWidth loading={working} onPress={() => void handleSave()} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: LAYOUT.screenInset, justifyContent: "space-between" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: LAYOUT.minTapTarget },
  headerAction: { minWidth: 64, minHeight: LAYOUT.minTapTarget, justifyContent: "center" },
  stage: { alignItems: "center", gap: SPACING.lg },
  viewport: { overflow: "hidden", borderRadius: RADII.md, backgroundColor: "#111111" },
  frame: { ...StyleSheet.absoluteFill, borderWidth: 1, borderRadius: RADII.md, borderColor: "rgba(255,255,255,0.28)" },
  circleGuide: { ...StyleSheet.absoluteFill, borderRadius: RADII.pill, borderWidth: 2, borderColor: "rgba(255,255,255,0.92)" },
  zoomRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: SPACING.sm, width: "100%", maxWidth: 280 },
  zoomButton: { width: 40, height: 40, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" },
  zoomTrack: { flex: 1, height: 4, borderRadius: RADII.pill, backgroundColor: "rgba(255,255,255,0.22)", overflow: "hidden" },
  zoomFill: { height: "100%", borderRadius: RADII.pill },
  errorWrap: { width: "100%", maxWidth: 360 },
  footer: { width: "100%", maxWidth: 420, alignSelf: "center" },
});
