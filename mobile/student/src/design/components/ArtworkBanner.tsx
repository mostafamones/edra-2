import { useState, type ReactNode } from "react";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import {
  remoteArtworkUri,
  resolveArtwork,
  type BundledArtworkId,
} from "../artwork/catalog.ts";
import { RADII, SPACING } from "../tokens/spacing.ts";

const ARTWORK_SOURCES: Record<BundledArtworkId, number> = {
  "abstract/eclipse": require("../artwork/generated/abstract--eclipse.png"),
  "physics/orbit": require("../artwork/generated/physics--orbit.png"),
  "physics/atom": require("../artwork/generated/physics--atom.png"),
  "languages/open-book": require("../artwork/generated/languages--open-book.png"),
  "mathematics/unit-circle": require("../artwork/generated/mathematics--unit-circle.png"),
  "chemistry/flask": require("../artwork/generated/chemistry--flask.png"),
  "biology/double-helix": require("../artwork/generated/biology--double-helix.png"),
  "coding/algorithms": require("../artwork/generated/coding--algorithms.png"),
};

export type ArtworkBannerVariant = "banner" | "tile";

export type ArtworkBannerProps = {
  /** Approved Edra artwork ID (e.g. `"physics/orbit"`). Unknown or missing IDs use the built-in fallback. */
  artwork?: string | null;
  /** Optional `#rrggbb` primary color override; defaults to the artwork's own primary. */
  color?: string | null;
  /** Optional published remote artwork URL; falls back cleanly to bundled art if unavailable or on error. */
  imageUri?: string | null;
  variant?: ArtworkBannerVariant;
  minHeight?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/**
 * Academy and unit artwork banner using the primary-driven OKLCH gradient (`bg-from` -> `bg-to` at ~115°)
 * with real owner-approved Edra artwork and an automatic built-in fallback.
 */
export function ArtworkBanner({
  artwork,
  color,
  imageUri,
  variant = "banner",
  minHeight = 148,
  children,
  style,
  accessibilityLabel,
}: ArtworkBannerProps) {
  // Remembered per URI, so one broken URL never blocks a later valid one.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const resolved = resolveArtwork(artwork, color);
  const remote = remoteArtworkUri(imageUri, failed);

  return (
    <View
      accessible={!children && Boolean(accessibilityLabel)}
      accessibilityLabel={children ? undefined : accessibilityLabel}
      style={[
        styles.container,
        variant === "banner" ? { minHeight } : styles.tile,
        style,
      ]}
    >
      <LinearGradient
        colors={[resolved.palette.bgFrom, resolved.palette.bgTo]}
        start={{ x: 0.05, y: 0.1 }}
        end={{ x: 0.95, y: 0.9 }}
        style={StyleSheet.absoluteFill}
      />

      <Image
        // A new image per source: a late error from an earlier URI can't mark the current one as failed.
        key={remote ?? `bundled:${resolved.id}`}
        source={remote ? { uri: remote } : ARTWORK_SOURCES[resolved.id]}
        accessible={false}
        resizeMode="contain"
        onError={() => {
          if (remote) setFailed((previous) => new Set(previous).add(remote));
        }}
        style={variant === "banner" ? styles.bannerArtwork : styles.tileArtwork}
      />

      {children ? (
        <View style={[styles.content, variant === "banner" ? styles.bannerContent : null]}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADII.lg,
    overflow: "hidden",
    position: "relative",
    justifyContent: "center",
  },
  tile: {
    aspectRatio: 1,
  },
  bannerArtwork: {
    position: "absolute",
    end: -6,
    top: "-9%",
    height: "118%",
    width: "48%",
    opacity: 0.95,
  },
  tileArtwork: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  content: {
    padding: SPACING.lg,
    gap: SPACING.xs,
    zIndex: 1,
  },
  bannerContent: {
    maxWidth: "70%",
  },
});
