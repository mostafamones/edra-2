import type { ReactNode } from "react";
import { Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FONTS } from "../design/fonts";
import { useChromeColors } from "./colors";

/** Photos-style root header: large title, academy name beneath, optional trailing control. */
export function PageHeader({ title, subtitle, trailing }: { title: string; subtitle?: string; trailing?: (diameter: number) => ReactNode }) {
  const { top } = useSafeAreaInsets();
  const colors = useChromeColors();
  // Sizes measured from Photos on a 393 pt wide iPhone, scaled to this width (as the SwiftUI shell).
  const scale = useWindowDimensions().width / 393;
  const titleSize = 29 * scale;
  return (
    <View style={[styles.header, { paddingTop: top + 8 }]}>
      <View style={styles.row}>
        <View style={styles.text}>
          <Text
            accessibilityRole="header"
            numberOfLines={2}
            style={[
              styles.title,
              { fontSize: titleSize, color: colors.label },
              Platform.OS === "ios" && { lineHeight: Math.round(titleSize * 1.15) },
            ]}
          >
            {title}
          </Text>
          {!!subtitle && (
            <Text numberOfLines={1} style={[styles.subtitle, { color: colors.secondaryLabel }]}>
              {subtitle}
            </Text>
          )}
        </View>
        {trailing?.(43 * scale)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingBottom: 14 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  text: { flex: 1, minWidth: 0 },
  // Approved type scale: Poppins SemiBold page titles, Figtree for the academy line.
  // Poppins carries tall ascenders: no Android font padding, a tight line height, so the academy sits close beneath.
  title: { fontFamily: FONTS.pageTitle, includeFontPadding: false },
  subtitle: { fontSize: 15, lineHeight: 20, fontFamily: FONTS.bodyMedium, includeFontPadding: false },
});
