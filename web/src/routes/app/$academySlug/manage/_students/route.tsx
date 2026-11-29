import { createFileRoute, Outlet } from "@tanstack/react-router";
import { StudentsTabs } from "@/modules/navigation/components/students-tabs";

/** Students settings: one tab bar over Enrollment (with student codes), Bookings and Coupons. */
function Layout() {
  return (
    <main className="page-shell min-w-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <h1 className="sr-only">Students</h1>
        <StudentsTabs />
        <Outlet />
      </div>
    </main>
  );
}
export const Route = createFileRoute("/app/$academySlug/manage/_students")({ loader: async ({ parentMatchPromise }) => (await parentMatchPromise).loaderData, shouldReload: ({ cause }) => cause !== "stay", component: Layout });
