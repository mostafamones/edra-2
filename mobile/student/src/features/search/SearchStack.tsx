import { createNativeStackNavigator, type NativeStackScreenProps } from "@react-navigation/native-stack";
import { Platform } from "react-native";

import type { StudentSearchService } from "../../api/studentSearch.ts";
import type { HomeContext } from "../home/seams.ts";
import { LESSON_PAGES, type LessonPagesBinding } from "../lessons/LessonsTab.tsx";
import type { LessonTarget, UnitTarget } from "../lessons/destinations.ts";
import { LessonPagesProvider } from "../lessons/pagesContext.tsx";
import { SearchScreen } from "./SearchScreen.tsx";

export type SearchStackParamList = {
  SearchHome: undefined;
  Unit: UnitTarget;
  Lesson: LessonTarget;
};

const Stack = createNativeStackNavigator<SearchStackParamList>();
type ScreenProps<K extends keyof SearchStackParamList> = NativeStackScreenProps<SearchStackParamList, K>;

/**
 * Nested stack for Global Search: keeps `SearchScreen` mounted (preserving query, academy filter,
 * type filter and scroll position) while pushing a matching Unit (expanded directly to a matching
 * section when applicable) or Lesson above it.
 */
export function SearchStack({
  context,
  service,
  lessonPages,
  onClose,
  tabbed = false,
}: {
  context: HomeContext;
  service: StudentSearchService;
  lessonPages?: LessonPagesBinding;
  onClose?: () => void;
  tabbed?: boolean;
}) {
  const Unit = lessonPages ? LESSON_PAGES.unit ?? null : null;
  const Lesson = lessonPages ? LESSON_PAGES.lesson ?? null : null;

  const stack = (
    <Stack.Navigator screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen
        name="SearchHome"
        options={{
          headerShown: Platform.OS === "ios",
          title: "Search",
          ...(Platform.OS === "ios" ? { headerTitle: "", headerLargeTitleEnabled: false, headerTransparent: true } : undefined),
        }}
      >
        {({ navigation }: ScreenProps<"SearchHome">) => (
          <SearchScreen
            context={context}
            service={service}
            onClose={onClose}
            tabbed={tabbed}
            openUnit={Unit ? (target) => navigation.push("Unit", target) : undefined}
            openLesson={Lesson ? (target) => navigation.push("Lesson", target) : undefined}
          />
        )}
      </Stack.Screen>
      {Unit ? (
        <Stack.Screen name="Unit" options={{ headerShown: false, title: "Unit" }}>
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
        <Stack.Screen name="Lesson" options={{ title: "Lesson" }}>
          {({ navigation, route }: ScreenProps<"Lesson">) => (
            <Lesson
              target={route.params}
              context={context}
              openLesson={(target) => navigation.push("Lesson", target)}
              close={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
      ) : null}
    </Stack.Navigator>
  );

  return lessonPages ? (
    <LessonPagesProvider service={lessonPages.service} actions={lessonPages.actions} scope={context.scope}>
      {stack}
    </LessonPagesProvider>
  ) : (
    stack
  );
}
