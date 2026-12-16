import { createNativeStackNavigator, type NativeStackScreenProps } from "@react-navigation/native-stack";

import type { LessonDetailsService, LessonsService } from "../../api/studentLessons.ts";
import type { HomeContext } from "../home/seams.ts";
import type { LessonActions } from "./actions.ts";
import type { LessonsDestinations, LessonsStackParamList } from "./destinations.ts";
import { LessonPage } from "./LessonScreen.tsx";
import { LibraryHost } from "./LibraryScreen.tsx";
import { LESSONS_MESSAGES } from "./messages.ts";
import { LessonPagesProvider } from "./pagesContext.tsx";
import { UnitPage } from "./UnitScreen.tsx";

/** Milestone 13's unit and lesson pages, bound through `LessonsTab`'s `pages`. */
export const LESSON_PAGES: LessonsDestinations = Object.freeze({ unit: UnitPage, lesson: LessonPage });

/** The unit and lesson pages' service and the later flows' typed actions (unbound actions hide their controls). */
export type LessonPagesBinding = Readonly<{ service: LessonDetailsService; actions?: LessonActions | null }>;

const Stack = createNativeStackNavigator<LessonsStackParamList>();

type ScreenProps<K extends keyof LessonsStackParamList> = NativeStackScreenProps<LessonsStackParamList, K>;

/**
 * The Lessons tab: its own native stack inside the shell, so the unit and lesson pages keep the tab bar and
 * Back returns to the library with its scroll position. `pages` binds milestone 13's unit and lesson pages
 * (`LESSON_PAGES`) with their service and actions; `destinations` overrides them (development previews).
 * `Unit` and `Lesson` are registered only when bound, so no row leads to a dead route.
 */
export function LessonsTab({
  context,
  service,
  pages = null,
  destinations,
}: {
  context: HomeContext;
  service: LessonsService;
  pages?: LessonPagesBinding | null;
  destinations?: LessonsDestinations;
}) {
  const bound = destinations ?? (pages ? LESSON_PAGES : {});
  const Unit = bound.unit ?? null;
  const Lesson = bound.lesson ?? null;
  const stack = (
    <Stack.Navigator screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="Library" options={{ headerShown: false, title: LESSONS_MESSAGES.title }}>
        {({ navigation }: ScreenProps<"Library">) => (
          <LibraryHost
            context={context}
            service={service}
            openUnit={Unit ? (target) => navigation.push("Unit", target) : undefined}
            openLesson={Lesson ? (target) => navigation.push("Lesson", target) : undefined}
          />
        )}
      </Stack.Screen>
      {Unit ? (
        <Stack.Screen name="Unit" options={({ route }: ScreenProps<"Unit">) => ({ title: route.params.title })}>
          {({ navigation, route }: ScreenProps<"Unit">) => (
            <Unit
              target={route.params}
              context={context}
              openLesson={Lesson ? (target) => navigation.push("Lesson", target) : undefined}
              close={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
      ) : null}
      {Lesson ? (
        <Stack.Screen name="Lesson" options={({ route }: ScreenProps<"Lesson">) => ({ title: route.params.title })}>
          {({ navigation, route }: ScreenProps<"Lesson">) => (
            <Lesson target={route.params} context={context} openLesson={(target) => navigation.push("Lesson", target)} close={() => navigation.goBack()} />
          )}
        </Stack.Screen>
      ) : null}
    </Stack.Navigator>
  );
  return pages ? (
    <LessonPagesProvider service={pages.service} actions={pages.actions} scope={context.scope}>
      {stack}
    </LessonPagesProvider>
  ) : (
    stack
  );
}
