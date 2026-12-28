import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useIsFocused } from "@react-navigation/native";
import { useEffect, type ReactNode } from "react";

import type { AcademicNotesService } from "../../api/academicNotes.ts";
import type { AttendanceService, ClassTarget } from "../../api/attendance.ts";
import type { NotificationsService } from "../../api/notifications.ts";
import type { ResultsService } from "../../api/results.ts";
import type { AuthenticatedDeepLink } from "../../links/deepLinks.ts";
import { AttendanceScreen } from "../attendance/AttendanceScreen.tsx";
import type { HomeContext, HomeNavigation, HomeSeams } from "../home/seams.ts";
import type { LessonTarget } from "../lessons/destinations.ts";
import { LessonPagesProvider } from "../lessons/pagesContext.tsx";
import { NotificationsScreen, type NotificationsDestinations } from "../notifications/NotificationsScreen.tsx";
import { ResultsScreen } from "../results/ResultsScreen.tsx";
import { RecordsBackButton } from "./RecordsHeader.tsx";
import { canFollowRecordsLink, canOpenRecords } from "./navigation.ts";

export type RecordsServices = Readonly<{
  results: ResultsService | null;
  attendance: AttendanceService | null;
  notifications?: NotificationsService | null;
  academicNotes?: AcademicNotesService | null;
}>;

type RecordsNavigation = Pick<HomeNavigation, "openResults" | "openAttendance" | "openClass"> & {
  openNotifications?: () => void;
  openLesson?: (target: LessonTarget) => void;
};
type ListTarget = { academyId: string | null };
type NotificationsParams = {
  academyId: string | null;
  initialAnnouncement?: Readonly<{ academyId: string; announcementId: string }> | null;
  initialAcademicNote?: Readonly<{ academyId: string; noteId: string }> | null;
};
const Stack = createNativeStackNavigator<{
  Shell: undefined;
  Results: ListTarget;
  Attendance: ListTarget & { initialClass?: ClassTarget };
  ClassLesson: LessonTarget & { fromClass?: boolean };
  Notifications: NotificationsParams;
}>();

/** A stack above the tabs keeps the shell and its feed in place while reading records and notifications. */
export function RecordsStack({
  context,
  services,
  lesson: Lesson,
  lessonPages,
  hour12 = true,
  onUnreadChanged,
  pendingDestination = null,
  consumeDestination,
  renderShell,
}: {
  context: HomeContext | null;
  services: RecordsServices;
  lesson: HomeSeams["lesson"];
  lessonPages: HomeSeams["lessonPages"];
  hour12?: boolean;
  onUnreadChanged?: (unread: number) => void;
  pendingDestination?: AuthenticatedDeepLink | null;
  consumeDestination?: () => AuthenticatedDeepLink | null;
  renderShell: (navigation: RecordsNavigation) => ReactNode;
}) {
  const { results, attendance, notifications = null, academicNotes = null } = services;
  const available = context && canOpenRecords(context, null) ? context : null;
  return (
    <Stack.Navigator screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="Shell" options={{ headerShown: false, title: "Home" }}>
        {({ navigation }) => (
          <>
            {available && notifications && pendingDestination && consumeDestination ? (
              <DestinationRouter
                destination={pendingDestination}
                consume={consumeDestination}
                onOpen={(params) => navigation.navigate("Notifications", params)}
              />
            ) : null}
            {renderShell(available ? {
              openResults: results ? (target) => {
                if (canOpenRecords(available, target.academyId)) navigation.navigate("Results", target);
              } : undefined,
              openAttendance: attendance ? (target) => {
                if (canOpenRecords(available, target.academyId, "attendance")) navigation.navigate("Attendance", target);
              } : undefined,
              openClass: attendance ? (target) => {
                if ((target.sessionId || target.scheduleId) && canOpenRecords(available, target.academyId, "attendance")) {
                  navigation.navigate("Attendance", { academyId: target.academyId, initialClass: target });
                }
              } : undefined,
              openNotifications: notifications ? () => {
                const academyId = available.selection.kind === "academy" ? available.selection.academyId : null;
                navigation.navigate("Notifications", { academyId, initialAnnouncement: null });
              } : undefined,
              openLesson: Lesson && lessonPages ? (target) => {
                if (canFollowRecordsLink(available, target.academyId)) {
                  navigation.push("ClassLesson", target);
                }
              } : undefined,
            } : {})}
          </>
        )}
      </Stack.Screen>
      {available && results ? (
        <Stack.Screen name="Results" options={{ headerShown: false, title: "Results" }}>
          {({ navigation, route }) => (
            <RecordsRoute allowed={canOpenRecords(available, route.params.academyId)} close={() => navigation.popToTop()}>
              <ResultsScreen
                context={available}
                academyId={route.params.academyId}
                service={results}
                close={() => navigation.goBack()}
                openWork={(target) => {
                  if (navigation.isFocused() && canFollowRecordsLink(available, target.academyId)) available.openWork?.(target, "Results");
                }}
              />
            </RecordsRoute>
          )}
        </Stack.Screen>
      ) : null}
      {available && attendance ? (
        <Stack.Screen name="Attendance" options={{ headerShown: false, title: "Attendance" }}>
          {({ navigation, route }) => (
            <RecordsRoute allowed={canOpenRecords(available, route.params.academyId, "attendance")} close={() => navigation.popToTop()}>
              <AttendanceScreen
                context={available}
                {...route.params}
                service={attendance}
                close={() => navigation.goBack()}
                openLesson={({ academyId, lessonId, title }) => {
                  if (Lesson && lessonPages && navigation.isFocused() && canFollowRecordsLink(available, academyId)) {
                    navigation.push("ClassLesson", { academyId, lessonId, title, fromClass: true });
                  }
                }}
              />
            </RecordsRoute>
          )}
        </Stack.Screen>
      ) : null}
      {available && attendance && Lesson && lessonPages ? (
        <Stack.Screen
          name="ClassLesson"
          options={({ navigation, route }) => ({
            title: "Lesson",
            headerBackVisible: route.params.fromClass ? false : undefined,
            headerLeft: route.params.fromClass ? () => <RecordsBackButton label="Back to Attendance" close={() => navigation.goBack()} /> : undefined,
          })}
        >
          {({ navigation, route }) => (
            <LessonPagesProvider {...lessonPages} scope={available.scope}>
              <Lesson
                context={available}
                target={route.params}
                openLesson={(target) => {
                  if (canFollowRecordsLink(available, target.academyId)) navigation.push("ClassLesson", target);
                }}
                close={() => navigation.goBack()}
              />
            </LessonPagesProvider>
          )}
        </Stack.Screen>
      ) : null}
      {available && notifications ? (
        <Stack.Screen name="Notifications" options={{ headerShown: false, title: "Notifications" }}>
          {({ navigation, route }) => {
            const destinations: NotificationsDestinations = {
              openClass: attendance ? (target) => {
                if ((target.sessionId || target.scheduleId) && canOpenRecords(available, target.academyId, "attendance")) {
                  navigation.navigate("Attendance", { academyId: target.academyId, initialClass: target });
                }
              } : undefined,
              openResults: results ? (target) => {
                if (canOpenRecords(available, target.academyId)) navigation.navigate("Results", target);
              } : undefined,
              openLesson: Lesson && lessonPages ? (target) => {
                if (canFollowRecordsLink(available, target.academyId)) {
                  navigation.push("ClassLesson", target);
                }
              } : undefined,
              openAssignment: available.openWork ? (target) => {
                if (canFollowRecordsLink(available, target.academyId)) available.openWork?.(target, "Home");
              } : undefined,
              openExam: available.openWork ? (target) => {
                if (canFollowRecordsLink(available, target.academyId)) available.openWork?.(target, "Home");
              } : undefined,
            };
            return (
              <NotificationsFocusedRoute
                service={notifications}
                academicNotesService={academicNotes}
                context={available}
                initialAcademyId={route.params.academyId}
                initialAnnouncement={route.params.initialAnnouncement ?? null}
                initialAcademicNote={route.params.initialAcademicNote ?? null}
                hour12={hour12}
                destinations={destinations}
                onUnreadChanged={onUnreadChanged}
                onClose={() => navigation.goBack()}
              />
            );
          }}
        </Stack.Screen>
      ) : null}
    </Stack.Navigator>
  );
}

function DestinationRouter({
  destination,
  consume,
  onOpen,
}: {
  destination: AuthenticatedDeepLink;
  consume: () => AuthenticatedDeepLink | null;
  onOpen: (params: NotificationsParams) => void;
}) {
  useEffect(() => {
    const next = consume();
    if (!next) return;
    if (next.type === "notifications") {
      onOpen({ academyId: null, initialAnnouncement: null, initialAcademicNote: null });
    } else if (next.type === "announcement") {
      onOpen({
        academyId: null,
        initialAnnouncement: { academyId: next.academyId, announcementId: next.announcementId },
        initialAcademicNote: null,
      });
    } else if (next.type === "academic_note") {
      onOpen({
        academyId: null,
        initialAnnouncement: null,
        initialAcademicNote: { academyId: next.academyId, noteId: next.noteId },
      });
    }
  }, [destination]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function NotificationsFocusedRoute({
  service,
  academicNotesService,
  context,
  initialAcademyId,
  initialAnnouncement,
  initialAcademicNote,
  hour12,
  destinations,
  onUnreadChanged,
  onClose,
}: {
  service: NotificationsService;
  academicNotesService: AcademicNotesService | null;
  context: HomeContext;
  initialAcademyId: string | null;
  initialAnnouncement: Readonly<{ academyId: string; announcementId: string }> | null;
  initialAcademicNote: Readonly<{ academyId: string; noteId: string }> | null;
  hour12: boolean;
  destinations: NotificationsDestinations;
  onUnreadChanged?: (unread: number) => void;
  onClose: () => void;
}) {
  const focused = useIsFocused();
  return (
    <NotificationsScreen
      service={service}
      academicNotesService={academicNotesService}
      scope={context.scope}
      academies={context.academies.map((a) => ({ id: a.id, name: a.name }))}
      homeContext={context}
      initialAcademyId={initialAcademyId}
      initialAnnouncement={initialAnnouncement}
      initialAcademicNote={initialAcademicNote}
      hour12={hour12}
      destinations={destinations}
      onUnreadChanged={onUnreadChanged}
      onContextLost={context.shell.reloadAcademies}
      onClose={onClose}
      focused={focused}
    />
  );
}

function RecordsRoute({ allowed, close, children }: { allowed: boolean; close: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!allowed) close();
  }, [allowed, close]);
  return allowed ? children : null;
}
