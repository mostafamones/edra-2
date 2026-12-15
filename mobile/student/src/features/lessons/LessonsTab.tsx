import { createNativeStackNavigator, type NativeStackScreenProps } from "@react-navigation/native-stack";

import type { LessonsService } from "../../api/studentLessons.ts";
import type { HomeContext } from "../home/seams.ts";
import type { LessonsDestinations, LessonsStackParamList } from "./destinations.ts";
import { LibraryHost } from "./LibraryScreen.tsx";
import { LESSONS_MESSAGES } from "./messages.ts";

const Stack = createNativeStackNavigator<LessonsStackParamList>();

type ScreenProps<K extends keyof LessonsStackParamList> = NativeStackScreenProps<LessonsStackParamList, K>;

/**
 * The Lessons tab: its own native stack inside the shell, so the unit and lesson pages keep the tab bar and
 * Back returns to the library with its scroll position. `Unit` and `Lesson` are registered only when
 * milestone 13 binds them (`destinations`); until then no row leads anywhere.
 */
export function LessonsTab({ context, service, destinations = {} }: { context: HomeContext; service: LessonsService; destinations?: LessonsDestinations }) {
  const Unit = destinations.unit ?? null;
  const Lesson = destinations.lesson ?? null;
  return (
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
}
