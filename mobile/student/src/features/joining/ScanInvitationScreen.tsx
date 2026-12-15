import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { useIsFocused } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Icon, LAYOUT, RADII, SPACING, Text, useTheme } from "../../design/index.ts";
import type { AcceptResult } from "../../links/intake.ts";
import { useAnnounce, useAppActive } from "../registration/hooks.ts";
import { PasteInvitationSheet } from "./JoiningScreens.tsx";
import { acceptMessage } from "./messages.ts";

export const CAMERA_MESSAGES = {
  denied: "Camera access is off. Paste the invite link instead, or allow the camera in Settings.",
  unavailable: "The camera isn't available. Paste the invite link instead.",
} as const;

/**
 * Full-screen QR scanner for academy invitations. Scanned text is parsed only, never opened or fetched,
 * and a recognised invitation becomes the pending one without joining: the root then shows its preview.
 * Unrecognised codes keep scanning (each is reported once). Camera denial offers paste and Settings.
 */
export function ScanInvitationScreen({ accept, onDone }: { accept: (text: string) => Promise<AcceptResult>; onDone: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const busy = useRef(false);
  const done = useRef(false);
  // The last unrecognised value, compared only in memory so the same code isn't reported repeatedly.
  const rejected = useRef<string | null>(null);
  useAnnounce(message);

  useEffect(() => {
    if (permission && !permission.granted && permission.status === "undetermined" && permission.canAskAgain) void requestPermission();
  }, [permission, requestPermission]);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };

  const scanned = async ({ data }: BarcodeScanningResult) => {
    if (busy.current || done.current || typeof data !== "string" || data === rejected.current) return;
    busy.current = true;
    const result = await accept(data);
    busy.current = false;
    if (result === "accepted") return finish();
    rejected.current = data;
    setMessage(acceptMessage(result));
  };

  const granted = permission?.granted === true && !cameraFailed;
  const denied = permission !== null && !permission.granted && (permission.status === "denied" || !permission.canAskAgain);
  const frame = Math.min(280, width - 2 * (LAYOUT.screenInset + SPACING.xl));

  return (
    <View style={[styles.screen, { backgroundColor: "#000000" }]}>
      <StatusBar style="light" />
      {granted && focused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          active={focused && appActive && !pasting}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={focused && appActive && !pasting ? (result) => void scanned(result) : undefined}
          onMountError={() => setCameraFailed(true)}
          accessible={false}
        />
      ) : null}

      <View style={[styles.top, { paddingTop: insets.top + SPACING.sm }]}>
        <Pressable
          onPress={finish}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={4}
          style={({ pressed }) => [styles.round, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="cancel-01" size={20} color="#FFFFFF" />
        </Pressable>
        <Text variant="cardTitle" tone="onBanner" accessibilityRole="header" style={styles.title}>
          Scan academy invite
        </Text>
        <View style={styles.round} />
      </View>

      <View style={styles.middle}>
        {granted ? (
          <View
            style={[styles.frame, { width: frame, height: frame, borderColor: colors.primary }]}
            accessible
            accessibilityLabel="Point the camera at the invitation QR code"
          />
        ) : denied || cameraFailed ? (
          <Text variant="bodyMedium" tone="onBanner" style={styles.notice}>
            {cameraFailed ? CAMERA_MESSAGES.unavailable : CAMERA_MESSAGES.denied}
          </Text>
        ) : null}
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + SPACING.lg }]}>
        {granted ? (
          <View style={styles.pill} accessible accessibilityLiveRegion="polite" accessibilityRole="text">
            <Icon name={message ? "alert-circle" : "qr-code"} size={18} color="#FFFFFF" />
            <Text variant="label" tone="onBanner">
              {message ?? "Scanning…"}
            </Text>
          </View>
        ) : null}
        {denied && !permission?.canAskAgain ? (
          <Button label="Open Settings" variant="banner" onPress={() => void Linking.openSettings().catch(() => {})} />
        ) : denied ? (
          <Button label="Allow camera" variant="banner" onPress={() => void requestPermission()} />
        ) : null}
        <Button label="Paste invite link" variant="banner" leadingIcon="link-01" onPress={() => setPasting(true)} />
      </View>

      <PasteInvitationSheet
        visible={pasting}
        onClose={() => setPasting(false)}
        accept={async (text) => {
          const result = await accept(text);
          if (result === "accepted") {
            setPasting(false);
            finish();
          }
          return result;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: LAYOUT.screenInset,
  },
  round: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: LAYOUT.minTapTarget / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  title: { flex: 1, textAlign: "center" },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: LAYOUT.screenInset + SPACING.xl },
  frame: { borderWidth: 3, borderRadius: RADII.xl },
  notice: { textAlign: "center" },
  bottom: { alignItems: "center", gap: SPACING.md, paddingHorizontal: LAYOUT.screenInset },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    minHeight: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
  },
});
