import { useState, type Ref } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

import { Icon, type IconName } from "../icons/Icon.tsx";
import { useTheme } from "../theme.tsx";
import { LAYOUT, RADII, SPACING } from "../tokens/spacing.ts";
import { FONT_FAMILIES } from "../tokens/typography.ts";
import { Text } from "./Text.tsx";

export type TextFieldProps = Omit<TextInputProps, "style" | "placeholderTextColor"> & {
  label: string;
  error?: string;
  leadingIcon?: IconName;
  prefixText?: string;
  passwordToggle?: boolean;
  disabled?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  /** The underlying input, for moving focus between fields. */
  inputRef?: Ref<TextInputInstance>;
};

export function TextField({
  label,
  error,
  leadingIcon,
  prefixText,
  passwordToggle = false,
  secureTextEntry = false,
  disabled = false,
  editable,
  onFocus,
  onBlur,
  containerStyle,
  accessibilityLabel,
  inputRef,
  ...inputProps
}: TextFieldProps) {
  const { colors, fontsLoaded } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const isEditable = editable ?? !disabled;
  const isSecure = (secureTextEntry || passwordToggle) && !revealed;

  const borderColor = error
    ? colors.destructive
    : focused
      ? colors.inputFocusBorder
      : colors.inputBorder;

  return (
    <View style={[styles.container, containerStyle]}>
      <Text variant="label" style={styles.label}>
        {label}
      </Text>

      <View
        style={[
          styles.field,
          {
            backgroundColor: colors.inputBackground,
            borderColor,
            opacity: isEditable ? 1 : 0.55,
          },
        ]}
      >
        {leadingIcon ? (
          <View style={styles.leading}>
            <Icon name={leadingIcon} size={18} color={colors.mutedForeground} />
          </View>
        ) : null}

        {prefixText ? (
          <View style={styles.prefixWrap}>
            <Text variant="bodyMedium" style={styles.prefixText}>
              {prefixText}
            </Text>
            <View style={[styles.prefixDivider, { backgroundColor: colors.border }]} />
          </View>
        ) : null}

        <TextInput
          {...inputProps}
          ref={inputRef}
          editable={isEditable}
          secureTextEntry={isSecure}
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.primary}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityHint={error ?? inputProps.accessibilityHint}
          accessibilityState={{ disabled: !isEditable }}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            {
              color: colors.foreground,
              fontFamily: fontsLoaded ? FONT_FAMILIES.bodyRegular : undefined,
            },
          ]}
        />

        {passwordToggle ? (
          <Pressable
            onPress={() => setRevealed((prev) => !prev)}
            disabled={!isEditable}
            accessibilityRole="button"
            accessibilityLabel={revealed ? "Hide password" : "Show password"}
            hitSlop={8}
            style={styles.trailingButton}
          >
            <Icon name={revealed ? "view-off" : "view"} size={20} color={colors.mutedForeground} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.errorRow}
        >
          <Icon name="alert-circle" size={16} color={colors.destructive} />
          <Text variant="caption" tone="destructive" style={styles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
  },
  label: {
    marginStart: 2,
  },
  field: {
    minHeight: 52,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
  },
  leading: {
    alignItems: "center",
    justifyContent: "center",
  },
  prefixWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  prefixText: {
    fontVariant: ["tabular-nums"],
  },
  prefixDivider: {
    width: StyleSheet.hairlineWidth * 2,
    height: 20,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: SPACING.sm,
  },
  trailingButton: {
    minWidth: LAYOUT.minTapTarget,
    minHeight: LAYOUT.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    marginEnd: -SPACING.xs,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginStart: 2,
  },
  errorText: {
    flex: 1,
  },
});
