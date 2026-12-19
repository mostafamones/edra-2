import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { ConnectedAcademy } from "../../api/academies.ts";
import type { AttendanceDetail, AttendanceFailure, ClassMaterial, RelatedClass } from "../../api/attendance.ts";
import { Hairline, Icon, LAYOUT, LoadingState, RADII, Sheet, SPACING, Text, useTheme } from "../../design";
import { useHour12 } from "../../services.tsx";
import type { HomeNavigation } from "../home/seams.ts";
import { AttendanceError, Mark, SuspendedAttendance } from "./Feedback.tsx";
import { classDate } from "./present.ts";

type OpenLesson = NonNullable<HomeNavigation["openLesson"]>;

export function ClassSheet({ readKey, visible, detail, error, academy, close, retry, openClass, openLesson }: {
  readKey: string;
  visible: boolean;
  detail: AttendanceDetail | null;
  error: AttendanceFailure | null;
  academy: ConnectedAcademy;
  close: () => void;
  retry: () => void;
  openClass: (sessionId: string) => void;
  openLesson: OpenLesson;
}) {
  // The native sheet can unmount its scroll view while a lesson is open.
  const contentKey = detail ? readKey : null;
  const scroll = useMemo(() => ({ y: 0 }), [contentKey]);

  const feedback = error ? <AttendanceError kind="class" error={error} retry={retry} refreshFailed={!!detail} /> : null;
  const guidance = academy.access === "suspended" ? <SuspendedAttendance /> : null;
  return (
    <Sheet visible={visible} title={detail?.title ?? "Class details"} onClose={close} scrollPosition={detail ? scroll : undefined} scrollKey={readKey} footer={detail ? feedback : undefined}>
      {detail ? (
        <>
          {guidance}
          <ClassContent detail={detail} academy={academy.name} openClass={openClass} openLesson={academy.access === "active" ? openLesson : undefined} />
        </>
      ) : (
        <>
          {guidance}
          {feedback ?? <LoadingState label="Loading class" />}
        </>
      )}
    </Sheet>
  );
}

function ClassContent({ detail, academy, openClass, openLesson }: {
  detail: AttendanceDetail;
  academy: string;
  openClass: (sessionId: string) => void;
  openLesson?: OpenLesson;
}) {
  const hour12 = useHour12();
  const start = classDate(detail.startsAt, hour12);
  const end = detail.endsAt ? classDate(detail.endsAt, hour12) : null;
  const coverage = detail.status === "absent" && detail.related.some((item) => item.relationship === "replacement");
  const covered = coverage ? detail.materials.filter((material) => material.madeUp) : [];
  const missed = coverage ? detail.materials.filter((material) => !material.madeUp) : [];
  const openMaterial = (material: ClassMaterial) => {
    if (!material.lesson || !openLesson) return undefined;
    const { id, title, unitId } = material.lesson;
    return () => openLesson({ academyId: detail.academyId, lessonId: id, title, unitId });
  };
  return (
    <>
      <View style={styles.aligned}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{academy}</Text>
          <Text variant="caption" tone="muted">{start.longDate} · {start.time}</Text>
          {detail.status === null && end ? (
            <Text variant="caption" tone="muted">Ends {end.date === start.date ? end.time : `${end.longDate} · ${end.time}`}</Text>
          ) : null}
          {detail.location ? <Text variant="caption" tone="muted">{detail.location}</Text> : null}
        </View>
        {detail.status ? <Mark status={detail.status} /> : (
          <Text variant="label" tone={detail.state === "live" ? "primary" : "muted"}>
            {detail.state === "live" ? "Live" : detail.state === "planned" ? "Upcoming" : "Pending attendance"}
          </Text>
        )}
      </View>
      {detail.related.map((item) => (
        <Related key={item.sessionId} item={item} open={() => openClass(item.sessionId)} />
      ))}
      {detail.materials.length ? (
        <>
          <Hairline />
          {coverage ? (
            <>
              <View style={styles.aligned}>
                <Text variant="cardTitle" style={styles.flex}>Material made up</Text>
                <Text variant="label" tone="primary">{covered.length} of {detail.materials.length}</Text>
              </View>
              <View>
                {covered.map((material, index) => (
                  <MaterialRow key={index} material={material} coverage="covered" open={openMaterial(material)} />
                ))}
              </View>
              {missed.length > 0 ? (
                <>
                  <Text variant="cardTitle">Still missed</Text>
                  <View>
                    {missed.map((material, index) => (
                      <MaterialRow key={index} material={material} coverage="missed" open={openMaterial(material)} />
                    ))}
                  </View>
                </>
              ) : null}
            </>
          ) : (
            <>
              <Text variant="cardTitle">Material taught</Text>
              <View>
                {detail.materials.map((material, index) => <MaterialRow key={index} material={material} open={openMaterial(material)} />)}
              </View>
            </>
          )}
        </>
      ) : null}
    </>
  );
}

function Related({ item, open }: { item: RelatedClass; open: () => void }) {
  const { colors } = useTheme();
  const hour12 = useHour12();
  const date = classDate(item.startsAt, hour12);
  return (
    <View style={styles.related}>
      <View style={styles.relationLabel}>
        <Icon name="link-01" size={16} color={colors.mutedForeground} />
        <Text variant="label" tone="muted">{item.relationship === "original" ? "Original class" : "Replacement class"}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={open}
        style={({ pressed }) => [
          styles.relatedCard,
          colors.background === colors.surface && { borderWidth: 1, borderColor: colors.border },
          { backgroundColor: pressed ? colors.surfaceMuted : colors.background },
        ]}
      >
        <View style={styles.flex}>
          <Text variant="bodyStrong">{item.title}</Text>
          <Text variant="caption" tone="muted">{date.longDate} · {date.time}</Text>
        </View>
        <Mark status={item.status} />
        <Icon name="chevron-right" size={14} color={colors.mutedForeground} />
      </Pressable>
    </View>
  );
}

function MaterialRow({ material, coverage, open }: { material: ClassMaterial; coverage?: "covered" | "missed"; open?: () => void }) {
  const { colors } = useTheme();
  const content = (
    <>
      {coverage === "missed" ? <Icon name="circle" size={18} color={colors.mutedForeground} /> : (
        <Icon name={coverage === "covered" ? "checkmark-circle-02" : "book-open-01"} size={18}
          color={coverage === "covered" ? colors.primary : colors.mutedForeground} />
      )}
      <Text style={styles.flex}>{material.title}</Text>
      {open ? <Icon name="chevron-right" size={15} color={colors.mutedForeground} /> : null}
    </>
  );
  return open ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open lesson, ${material.title}`}
      onPress={open}
      style={({ pressed }) => [styles.material, pressed && { backgroundColor: colors.surfaceMuted }]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={styles.material}>{content}</View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  aligned: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  related: { gap: SPACING.xs },
  relationLabel: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  relatedCard: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, padding: SPACING.sm, borderRadius: RADII.md },
  material: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, minHeight: LAYOUT.minTapTarget, paddingVertical: SPACING.xxs },
});
