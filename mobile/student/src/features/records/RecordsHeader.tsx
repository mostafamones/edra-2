import { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, LAYOUT, ListRow, RADII, Sheet, SheetRows, SPACING, Text, useTheme } from "../../design/index.ts";

export type RecordsPeriod = "30_days" | "90_days" | "academic_year";
export type RecordsAcademy = Readonly<{ id: string; name: string }>;
export type RecordsHeaderProps = {
  title: string;
  close: () => void;
  backLabel?: string;
  academies?: readonly RecordsAcademy[];
  academyId?: string | null;
  onAcademyChange?: (academyId: string | null) => void;
  period?: RecordsPeriod;
  periods?: readonly RecordsPeriod[];
  onPeriodChange?: (period: RecordsPeriod) => void;
};

const PERIOD_LABELS: Record<RecordsPeriod, string> = {
  "30_days": "Last 30 days",
  "90_days": "Last 90 days",
  academic_year: "Academic year",
};
const PERIODS: readonly RecordsPeriod[] = ["30_days", "90_days", "academic_year"];
const ALL_ACADEMIES = "All academies";

export function RecordsBackButton({ label, close }: { label: string; close: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={close}
      style={({ pressed }) => [styles.control, pressed && styles.pressed]}
    >
      <Icon name={Platform.OS === "android" ? "arrow-left-02" : "chevron-left"} size={16} color={colors.foreground} />
      <Text variant="bodyStrong" style={styles.controlLabel}>{label.replace(/^Back to /, "")}</Text>
    </Pressable>
  );
}

/** Shared chrome for the focused Results and Attendance screens. Filters update the current record view. */
export function RecordsHeader({
  title,
  close,
  backLabel = "Back to Home",
  academies = [],
  academyId = null,
  onAcademyChange,
  period,
  periods = PERIODS,
  onPeriodChange,
}: RecordsHeaderProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [picker, setPicker] = useState<{ kind: "academy" | "period"; visible: boolean }>({ kind: "academy", visible: false });
  const closePicker = () => setPicker((current) => ({ ...current, visible: false }));
  const academyName = academies.find((academy) => academy.id === academyId)?.name ?? ALL_ACADEMIES;
  const chooseAcademy = (id: string | null) => {
    closePicker();
    if (academyId !== id) onAcademyChange?.(id);
  };
  const choosePeriod = (value: RecordsPeriod) => {
    closePicker();
    if (period !== value) onPeriodChange?.(value);
  };

  return (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View style={styles.line}>
        <RecordsBackButton label={backLabel} close={close} />
        {onAcademyChange && academies.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Academy, ${academyName}`}
            accessibilityState={{ expanded: picker.visible && picker.kind === "academy" }}
            onPress={() => setPicker({ kind: "academy", visible: true })}
            style={({ pressed }) => [styles.control, pressed && styles.pressed]}
          >
            <Icon name="school-01" size={17} />
            <Text variant="bodyStrong" style={styles.controlLabel}>{academyName}</Text>
            <Icon name="arrow-down-01" size={14} color={colors.mutedForeground} />
          </Pressable>
        ) : onAcademyChange && academies.length === 1 ? (
          <View style={styles.control}>
            <Icon name="school-01" size={17} />
            <Text variant="bodyStrong" style={styles.controlLabel}>{academies[0]!.name}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.line}>
        <Text variant="display" style={styles.title}>{title}</Text>
        {period && onPeriodChange && periods.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Period, ${PERIOD_LABELS[period]}`}
            accessibilityState={{ expanded: picker.visible && picker.kind === "period" }}
            onPress={() => setPicker({ kind: "period", visible: true })}
            style={({ pressed }) => [styles.control, pressed && styles.pressed]}
          >
            <View style={[styles.period, { backgroundColor: colors.surfaceMuted }]}>
              <Icon name="calendar-clock" size={16} />
              <Text variant="label" style={styles.controlLabel}>{PERIOD_LABELS[period]}</Text>
              <Icon name="arrow-down-01" size={14} color={colors.mutedForeground} />
            </View>
          </Pressable>
        ) : null}
      </View>
      <Sheet visible={picker.visible} title={picker.kind === "academy" ? "Academies" : "Period"} onClose={closePicker}>
        <SheetRows>
          {picker.kind === "academy" ? (
            <>
              <FilterRow label={ALL_ACADEMIES} selected={academyId === null} onPress={() => chooseAcademy(null)} divider />
              {academies.map(({ id, name }, index) => (
                <FilterRow key={id} label={name} selected={academyId === id} onPress={() => chooseAcademy(id)} divider={index < academies.length - 1} />
              ))}
            </>
          ) : periods.map((value, index) => (
            <FilterRow key={value} label={PERIOD_LABELS[value]} selected={period === value} onPress={() => choosePeriod(value)} divider={index < periods.length - 1} />
          ))}
        </SheetRows>
      </Sheet>
    </View>
  );
}

function FilterRow({ label, selected, onPress, divider }: { label: string; selected: boolean; onPress: () => void; divider: boolean }) {
  const { colors } = useTheme();
  return (
    <ListRow
      title={label}
      accessibilityLabel={selected ? `${label}, selected` : label}
      trailing={selected ? <Icon name="tick-02" color={colors.primary} /> : undefined}
      showDivider={divider}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.sm, gap: SPACING.sm },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: SPACING.xs },
  title: { flexShrink: 1 },
  control: { minHeight: LAYOUT.minTapTarget, flexDirection: "row", alignItems: "center", gap: SPACING.xxs, maxWidth: "100%" },
  controlLabel: { flexShrink: 1 },
  period: { flexDirection: "row", alignItems: "center", flexShrink: 1, gap: SPACING.xxs, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, borderRadius: RADII.pill },
  pressed: { opacity: 0.6 },
});
