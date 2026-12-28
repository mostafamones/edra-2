import { useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";

import { Icon, RADII, Text, useTheme } from "../../design/index.ts";
import { initials } from "../home/selection.ts";

/** Circular avatar showing a signed picture with per-URL error fallback, else initials, else user icon. */
export function AvatarView({
  name,
  avatarUrl,
  size = 88,
  accessibilityLabel,
}: {
  name: string | null;
  avatarUrl: string | null;
  size?: number;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const letters = initials(name);
  const picture = avatarUrl && avatarUrl !== failed ? avatarUrl : null;
  const fontSize = Math.round(size * 0.36);

  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: RADII.pill,
          backgroundColor: colors.primaryTint,
        },
      ]}
    >
      {picture ? (
        <Image
          key={picture}
          source={{ uri: picture }}
          accessible={false}
          onError={() => setFailed(picture)}
          style={{ width: size, height: size, borderRadius: RADII.pill }}
        />
      ) : letters ? (
        <Text
          variant="title"
          maxFontSizeMultiplier={1.2}
          style={{
            color: colors.primaryTintForeground,
            fontSize,
            lineHeight: size,
            textAlign: "center",
            includeFontPadding: false,
            textAlignVertical: "center",
            paddingTop: 0,
            paddingBottom: Platform.OS === "ios" ? Math.round(size * 0.04) : 0,
          }}
        >
          {letters}
        </Text>
      ) : (
        <Icon name="user-circle" size={Math.round(size * 0.52)} color={colors.primaryTintForeground} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
});
