import { createFileRoute } from "@tanstack/react-router";

import { useAuth } from "@/modules/auth";
import { QuestionLibraryPage } from "@/modules/question-bank/library";
import { staffAcademy } from "./-scope";

function QuestionBank() {
  const academy = Route.useLoaderData();
  const { academySlug } = Route.useParams();
  const { user } = useAuth();
  if (!academy || !user) return null;
  return <QuestionLibraryPage key={JSON.stringify([academy.id, user.id, academy.manager])} manage={academy.manager}
    scope={{ academyId: academy.id, academySlug, accountId: user.id }} />;
}

export const Route = createFileRoute("/app/$academySlug/question-bank/")({
  loader: async ({ parentMatchPromise }) => staffAcademy((await parentMatchPromise).loaderData),
  component: QuestionBank,
});
