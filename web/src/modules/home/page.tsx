import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { AcademyEntry } from "@/modules/academies";
import { QuickActions, useCanonicalHref } from "@/modules/navigation";
import { useAccountProfile } from "@/modules/account";
import { AcademyGate, useAuth } from "@/modules/auth";
import { HomeConcerns } from "./components/concerns";
import { HeaderActions } from "@/components/shared/header-actions";
import { TodayEvents } from "@/modules/calendar";
import type { StudentSheetTab } from "@/modules/students/sheet";
import { homeLiveOptions } from "./queries";
import { homeOverviewOptions } from "./overview";
import { HomeView } from "./view";

const StudentSheet = lazy(() => import("@/modules/students/sheet").then((m) => ({ default: m.StudentSheet })));

export function StaffHomePage() {
  return <AcademyGate>{academy => <HomeContent key={academy.id} academy={academy} />}</AcademyGate>;
}

function HomeContent({ academy }: { academy: AcademyEntry }) {
  const href = useCanonicalHref();
  const account = useAccountProfile();
  const { user } = useAuth();
  const live = useInfiniteQuery(homeLiveOptions(academy.id));
  const overview = useQuery(homeOverviewOptions(academy.id));
  // The id outlives `open` so the sheet keeps its content while it animates closed.
  const [sheet, setSheet] = useState<{ recordId: string; tab: StudentSheetTab; open: boolean } | null>(null);
  const liveData = useMemo(() => live.data?.pages.flatMap(page => page.sessions), [live.data]);
  const liveRead = useMemo(() => ({ ...live, data: liveData }), [live, liveData]);
  const onOpenStudent = useCallback((recordId: string) => setSheet({ recordId, tab: "overview", open: true }), []);
  return <>
    <HeaderActions><TodayEvents academy={academy} /></HeaderActions>
    <HomeView name={account.name} actions={<QuickActions />} concerns={user && <HomeConcerns scope={{ academyId: academy.id, userId: user.id }} />} academyName={academy.name} base={href("/app")} live={liveRead} overview={overview} onOpenStudent={onOpenStudent} />
    {sheet && <Suspense fallback={null}><StudentSheet academy={academy} recordId={sheet.recordId} base={href("/app")} tab={sheet.tab} onTabChange={tab => setSheet({ ...sheet, tab })} open={sheet.open} onOpenChange={open => setSheet({ ...sheet, open })} recordLink /></Suspense>}
  </>;
}
