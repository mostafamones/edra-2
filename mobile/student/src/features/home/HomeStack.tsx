import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { ReactNode } from "react";

import type { LessonTarget, LessonsDestinations } from "../lessons/destinations.ts";
import type { HomeContext, HomeNavigation } from "./seams.ts";

const Stack = createNativeStackNavigator<{ Feed: undefined; Lesson: LessonTarget }>();

/** Keep the mounted feed and its carousel position beneath a lesson opened from Home. */
export function HomeStack({ context, lesson: Lesson, renderFeed }: {
  context: HomeContext;
  lesson: NonNullable<LessonsDestinations["lesson"]>;
  renderFeed: (openLesson: NonNullable<HomeNavigation["openLesson"]>) => ReactNode;
}) {
  return (
    <Stack.Navigator screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="Feed" options={{ headerShown: false, title: "Home" }}>
        {({ navigation }) => renderFeed(({ academyId, lessonId, title }) => navigation.push("Lesson", { academyId, lessonId, title }))}
      </Stack.Screen>
      <Stack.Screen name="Lesson" options={({ route }) => ({ title: route.params.title })}>
        {({ navigation, route }) => (
          <Lesson
            context={context}
            target={route.params}
            openLesson={(target) => navigation.push("Lesson", target)}
            close={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>
    </Stack.Navigator>
  );
}
