import { memo, useMemo, useState, type ReactNode } from "react";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import {
  remoteArtworkUri,
  resolveArtwork,
  type BundledArtworkId,
} from "../artwork/catalog.ts";
import { RADII, SPACING } from "../tokens/spacing.ts";

const ARTWORK_SOURCES: Record<BundledArtworkId, number> = {
  "physics/ac-oscillator": require("../artwork/generated/physics--ac-oscillator.png"),
  "physics/atom": require("../artwork/generated/physics--atom.png"),
  "physics/black-hole": require("../artwork/generated/physics--black-hole.png"),
  "physics/electric-circuit": require("../artwork/generated/physics--electric-circuit.png"),
  "physics/gas-piston": require("../artwork/generated/physics--gas-piston.png"),
  "physics/hydraulic-manometer": require("../artwork/generated/physics--hydraulic-manometer.png"),
  "physics/induction-coil": require("../artwork/generated/physics--induction-coil.png"),
  "physics/laser-cavity": require("../artwork/generated/physics--laser-cavity.png"),
  "physics/magnetic-field": require("../artwork/generated/physics--magnetic-field.png"),
  "physics/microchip-diode": require("../artwork/generated/physics--microchip-diode.png"),
  "physics/orbit": require("../artwork/generated/physics--orbit.png"),
  "physics/pendulum": require("../artwork/generated/physics--pendulum.png"),
  "physics/photoelectric-photon": require("../artwork/generated/physics--photoelectric-photon.png"),
  "physics/prism": require("../artwork/generated/physics--prism.png"),
  "physics/projectile": require("../artwork/generated/physics--projectile.png"),
  "physics/pulley-system": require("../artwork/generated/physics--pulley-system.png"),
  "physics/solar-turbine": require("../artwork/generated/physics--solar-turbine.png"),
  "physics/sound-waves": require("../artwork/generated/physics--sound-waves.png"),
  "physics/spectral-lines": require("../artwork/generated/physics--spectral-lines.png"),
  "physics/telescope": require("../artwork/generated/physics--telescope.png"),
  "physics/wave-interference": require("../artwork/generated/physics--wave-interference.png"),
  "mathematics/bell-curve": require("../artwork/generated/mathematics--bell-curve.png"),
  "mathematics/binomial-pascal": require("../artwork/generated/mathematics--binomial-pascal.png"),
  "mathematics/complex-plane": require("../artwork/generated/mathematics--complex-plane.png"),
  "mathematics/force-vectors": require("../artwork/generated/mathematics--force-vectors.png"),
  "mathematics/integral-area": require("../artwork/generated/mathematics--integral-area.png"),
  "mathematics/isometric-blocks": require("../artwork/generated/mathematics--isometric-blocks.png"),
  "mathematics/log-exponential": require("../artwork/generated/mathematics--log-exponential.png"),
  "mathematics/matrix-brackets": require("../artwork/generated/mathematics--matrix-brackets.png"),
  "mathematics/mobius-strip": require("../artwork/generated/mathematics--mobius-strip.png"),
  "mathematics/momentum-collision": require("../artwork/generated/mathematics--momentum-collision.png"),
  "mathematics/parabola-roots": require("../artwork/generated/mathematics--parabola-roots.png"),
  "mathematics/regression-scatter": require("../artwork/generated/mathematics--regression-scatter.png"),
  "mathematics/similar-triangles": require("../artwork/generated/mathematics--similar-triangles.png"),
  "mathematics/spatial-vectors": require("../artwork/generated/mathematics--spatial-vectors.png"),
  "mathematics/tangent-derivative": require("../artwork/generated/mathematics--tangent-derivative.png"),
  "mathematics/unit-circle": require("../artwork/generated/mathematics--unit-circle.png"),
  "mathematics/venn-diagram": require("../artwork/generated/mathematics--venn-diagram.png"),
  "chemistry/analytical-balance": require("../artwork/generated/chemistry--analytical-balance.png"),
  "chemistry/benzene": require("../artwork/generated/chemistry--benzene.png"),
  "chemistry/crystal-lattice": require("../artwork/generated/chemistry--crystal-lattice.png"),
  "chemistry/distillation": require("../artwork/generated/chemistry--distillation.png"),
  "chemistry/equilibrium-arrows": require("../artwork/generated/chemistry--equilibrium-arrows.png"),
  "chemistry/flask": require("../artwork/generated/chemistry--flask.png"),
  "chemistry/galvanic-cell": require("../artwork/generated/chemistry--galvanic-cell.png"),
  "chemistry/molecular-bond": require("../artwork/generated/chemistry--molecular-bond.png"),
  "chemistry/periodic-blocks": require("../artwork/generated/chemistry--periodic-blocks.png"),
  "chemistry/polymer-chain": require("../artwork/generated/chemistry--polymer-chain.png"),
  "chemistry/test-tubes": require("../artwork/generated/chemistry--test-tubes.png"),
  "chemistry/titration": require("../artwork/generated/chemistry--titration.png"),
  "chemistry/transition-alloy": require("../artwork/generated/chemistry--transition-alloy.png"),
  "biology/antibody-shield": require("../artwork/generated/biology--antibody-shield.png"),
  "biology/cell": require("../artwork/generated/biology--cell.png"),
  "biology/cell-division": require("../artwork/generated/biology--cell-division.png"),
  "biology/double-helix": require("../artwork/generated/biology--double-helix.png"),
  "biology/ecosystem-cycle": require("../artwork/generated/biology--ecosystem-cycle.png"),
  "biology/endocrine-feedback": require("../artwork/generated/biology--endocrine-feedback.png"),
  "biology/enzyme-substrate": require("../artwork/generated/biology--enzyme-substrate.png"),
  "biology/human-heart": require("../artwork/generated/biology--human-heart.png"),
  "biology/kidney-nephron": require("../artwork/generated/biology--kidney-nephron.png"),
  "biology/leaf": require("../artwork/generated/biology--leaf.png"),
  "biology/microscope": require("../artwork/generated/biology--microscope.png"),
  "biology/mitochondria": require("../artwork/generated/biology--mitochondria.png"),
  "biology/mushroom": require("../artwork/generated/biology--mushroom.png"),
  "biology/neuron": require("../artwork/generated/biology--neuron.png"),
  "biology/skeletal-joint": require("../artwork/generated/biology--skeletal-joint.png"),
  "languages/ampersand": require("../artwork/generated/languages--ampersand.png"),
  "languages/calligraphy-brush": require("../artwork/generated/languages--calligraphy-brush.png"),
  "languages/conversation": require("../artwork/generated/languages--conversation.png"),
  "languages/letterform": require("../artwork/generated/languages--letterform.png"),
  "languages/manuscript-scroll": require("../artwork/generated/languages--manuscript-scroll.png"),
  "languages/open-book": require("../artwork/generated/languages--open-book.png"),
  "languages/poetic-lyre": require("../artwork/generated/languages--poetic-lyre.png"),
  "languages/quill": require("../artwork/generated/languages--quill.png"),
  "languages/reading-stack": require("../artwork/generated/languages--reading-stack.png"),
  "languages/syntax-tree": require("../artwork/generated/languages--syntax-tree.png"),
  "languages/theater-masks": require("../artwork/generated/languages--theater-masks.png"),
  "coding/algorithms": require("../artwork/generated/coding--algorithms.png"),
  "coding/api-network": require("../artwork/generated/coding--api-network.png"),
  "coding/cloud-deploy": require("../artwork/generated/coding--cloud-deploy.png"),
  "coding/cpp": require("../artwork/generated/coding--cpp.png"),
  "coding/cybersecurity": require("../artwork/generated/coding--cybersecurity.png"),
  "coding/data-structures": require("../artwork/generated/coding--data-structures.png"),
  "coding/debugging": require("../artwork/generated/coding--debugging.png"),
  "coding/git-branch": require("../artwork/generated/coding--git-branch.png"),
  "coding/html-css": require("../artwork/generated/coding--html-css.png"),
  "coding/javascript": require("../artwork/generated/coding--javascript.png"),
  "coding/neural-network": require("../artwork/generated/coding--neural-network.png"),
  "coding/python": require("../artwork/generated/coding--python.png"),
  "coding/recursion": require("../artwork/generated/coding--recursion.png"),
  "coding/sql": require("../artwork/generated/coding--sql.png"),
  "coding/terminal-cli": require("../artwork/generated/coding--terminal-cli.png"),
  "coding/typescript": require("../artwork/generated/coding--typescript.png"),
  "abstract/eclipse": require("../artwork/generated/abstract--eclipse.png"),
  "abstract/ripples": require("../artwork/generated/abstract--ripples.png"),
  "abstract/spirograph": require("../artwork/generated/abstract--spirograph.png"),
  "abstract/steps-up": require("../artwork/generated/abstract--steps-up.png"),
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
  contentStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  /** When false, skips the built-in gradient fill so the caller's full-card gradient shows through. */
  showGradient?: boolean;
  /** Optional opacity override for the banner artwork image. */
  artworkOpacity?: number;
};

/**
 * Academy and unit artwork banner using the primary-driven OKLCH gradient (`bg-from` -> `bg-to` at ~115°)
 * with real owner-approved Edra artwork and an automatic built-in fallback.
 */
export const ArtworkBanner = memo(function ArtworkBanner({
  artwork,
  color,
  imageUri,
  variant = "banner",
  minHeight = 148,
  children,
  style,
  contentStyle,
  accessibilityLabel,
  showGradient = true,
  artworkOpacity,
}: ArtworkBannerProps) {
  // Remembered per URI, so one broken URL never blocks a later valid one.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const resolved = useMemo(() => resolveArtwork(artwork, color), [artwork, color]);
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
      {showGradient ? (
        <LinearGradient
          colors={[resolved.palette.bgFrom, resolved.palette.bgTo]}
          start={{ x: 0.05, y: 0.1 }}
          end={{ x: 0.95, y: 0.9 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      <Image
        // A new image per source: a late error from an earlier URI can't mark the current one as failed.
        key={remote ?? `bundled:${resolved.id}`}
        source={remote ? { uri: remote } : ARTWORK_SOURCES[resolved.id]}
        accessible={false}
        resizeMode="contain"
        onError={() => {
          if (remote) setFailed((previous) => new Set(previous).add(remote));
        }}
        style={[
          variant === "banner" ? styles.bannerArtwork : styles.tileArtwork,
          artworkOpacity !== undefined ? { opacity: artworkOpacity } : null,
        ]}
      />

      {children ? (
        <View style={[styles.content, variant === "banner" ? styles.bannerContent : null, contentStyle]}>
          {children}
        </View>
      ) : null}
    </View>
  );
});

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
