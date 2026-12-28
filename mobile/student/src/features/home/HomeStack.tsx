import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useContext, type ReactNode } from "react";

import type { StudentSearchService } from "../../api/studentSearch.ts";
import type { LessonTarget, LessonsDestinations, UnitTarget } from "../lessons/destinations.ts";
import { LESSON_PAGES, type LessonPagesBinding } from "../lessons/LessonsTab.tsx";
import { LessonPagesProvider } from "../lessons/pagesContext.tsx";
import { SearchScreen } from "../search/SearchScreen.tsx";
import type { HomeContext, HomeNavigation } from "./seams.ts";
import { ShellTabContext } from "./StudentShell.tsx";

const Stack = createNativeStackNavigator<{
  Feed: undefined;
  Search: undefined;
  Unit: UnitTarget;
  Lesson: LessonTarget;
}>();

/**
 * Keep the mounted feed and its carousel position beneath a lesson or Android Global Search opened
 * from Home. When Search pushes a matching Unit (with `focusSectionId`) or Lesson, Search stays
 * mounted underneath preserving query, filters and scroll position.
 */
export function HomeStack({
  context,
  lesson: Lesson,
  pages,
  search,
  renderFeed,
}: {
  pages?: LessonPagesBinding;
  context: HomeContext;
  lesson?: LessonsDestinations["lesson"];
  search?: StudentSearchService | null;
  renderFeed: (
    openLesson?: NonNullable<HomeNavigation["openLesson"]>,
    openSearch?: () => void,
  ) => ReactNode;
}) {
  const Unit = pages ? LESSON_PAGES.unit ?? null : null;
  const shellTabs = useContext(ShellTabContext);

  const stack = (
    <Stack.Navigator screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="Feed" options={{ headerShown: false, title: "Home" }}>
        {({ navigation }) =>
          renderFeed(
            Lesson
              ? ({ academyId, lessonId, title }) =>
                  shellTabs
                    ? shellTabs.openLessonInLessonsTab({ academyId, lessonId, title })
                    : navigation.push("Lesson", { academyId, lessonId, title })
              : undefined,
            search ? () => navigation.push("Search") : undefined,
          )
        }
      </Stack.Screen>
      {search ? (
        <Stack.Screen name="Search" options={{ headerShown: false, title: "Search" }}>
          {({ navigation }) => (
            <SearchScreen
              context={context}
              service={search}
              onClose={() => navigation.goBack()}
              openUnit={Unit ? (target) => navigation.push("Unit", target) : undefined}
              openLesson={Lesson ? (target) => navigation.push("Lesson", target) : undefined}
            />
          )}
        </Stack.Screen>
      ) : null}
      {Unit ? (
        <Stack.Screen name="Unit" options={{ headerShown: false, title: "Unit" }}>
          {({ navigation, route }) => (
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
        <Stack.Screen name="Lesson" options={{ title: "Lesson" }}>
          {({ navigation, route }) => (
            <Lesson
              context={context}
              target={route.params}
              openLesson={(target) => navigation.push("Lesson", target)}
              close={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
      ) : null}
    </Stack.Navigator>
  );
  return pages ? <LessonPagesProvider {...pages} scope={context.scope}>{stack}</LessonPagesProvider> : stack;
}
