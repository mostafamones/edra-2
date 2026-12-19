import { useState, type Ref } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from "react-native";

import { CODE_LENGTH } from "../../auth/registration.ts";
import { FONT_FAMILIES, Icon, RADII, SPACING, Text, useTheme } from "../../design/index.ts";

export type CodeFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  /** Called when the last digit is entered. */
  onComplete?: () => void;
  error?: string | null;
  disabled?: boolean;
  inputRef?: Ref<TextInputInstance>;
  accessibilityLabel?: string;
};

/**
 * Six-digit verification code. One real input carries the value, keyboard and SMS/one-time-code autofill;
 * the boxes only draw it and are hidden from screen readers, which read the single labelled input.
 */
export function CodeField({
  value,
  onChangeText,
  onComplete,
  error,
  disabled = false,
  inputRef,
  accessibilityLabel = "Verification code",
}: CodeFieldProps) {
  const { colors, fontsLoaded } = useTheme();
  const [focused, setFocused] = useState(false);
  const [input, setInput] = useState<TextInputInstance | null>(null);

  const assignRef = (instance: TextInputInstance | null) => {
    setInput(instance);
    if (typeof inputRef === "function") inputRef(instance);
    else if (inputRef) (inputRef as { current: TextInputInstance | null }).current = instance;
  };

  return (
    <View style={styles.container}>
      <Pressable
        onPress={() => input?.focus()}
        disabled={disabled}
        accessible={false}
        style={[styles.row, { opacity: disabled ? 0.55 : 1 }]}
      >
        {Array.from({ length: CODE_LENGTH }, (_, index) => {
          const digit = value[index] ?? "";
          const current = focused && index === Math.min(value.length, CODE_LENGTH - 1);
          return (
            <View
              key={index}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.cell,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: error ? colors.destructive : current ? colors.inputFocusBorder : colors.inputBorder,
                },
              ]}
            >
              <Text variant="section" style={styles.digit}>
                {digit}
              </Text>
            </View>
          );
        })}
        <TextInput
          ref={assignRef}
          value={value}
          onChangeText={(text) => {
            onChangeText(text);
            const digits = text.replace(/\D/g, "");
            if (digits.length >= CODE_LENGTH && value.length < CODE_LENGTH) onComplete?.();
          }}
          editable={!disabled}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete={Platform.OS === "android" ? "sms-otp" : "one-time-code"}
          maxLength={CODE_LENGTH * 2}
          caretHidden
          contextMenuHidden={false}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={error ?? undefined}
          accessibilityState={{ disabled }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          selectionColor="transparent"
          style={[styles.input, { fontFamily: fontsLoaded ? FONT_FAMILIES.bodyRegular : undefined }]}
        />
      </Pressable>
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorRow}>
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
  container: { gap: SPACING.xs },
  row: { flexDirection: "row", gap: SPACING.xs },
  cell: {
    flex: 1,
    aspectRatio: 0.9,
    maxHeight: 64,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  digit: { fontVariant: ["tabular-nums"] },
  // The real input covers the boxes so a tap anywhere focuses it; its own text is invisible.
  input: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, color: "transparent", opacity: 0.02, fontSize: 16 },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 6, marginStart: 2 },
  errorText: { flex: 1 },
});
