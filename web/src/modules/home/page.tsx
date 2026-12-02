import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { AcademyEntry } from "@/modules/academies";
import { QuickActions, useCanonicalHref } from "@/modules/navigation";
import { useAccountProfile } from "@/modules/account";
import { AcademyGate, useAuth } from "@/modules/auth";
import { HomeConcerns } from "./components/concerns";
import { HeaderActions } from "@/components/shared/header-actions";
import { TodayEvents } from "@/modules/calendar";
import { StudentProgressSheet, type ProgressTab } from "@/modules/students";
import { homeLiveOptions } from "./queries";
import { homeOverviewOptions } from "./overview";
import { HomeView } from "./view";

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
  const [watched, setWatched] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ProgressTab>("overview");
  return <>
    <HeaderActions><TodayEvents academy={academy} /></HeaderActions>
    <HomeView name={account.name} actions={<QuickActions />} concerns={user && <HomeConcerns scope={{ academyId: academy.id, userId: user.id }} />} academyName={academy.name} base={href("/app")} live={{ ...live, data: live.data?.pages.flatMap(page => page.sessions) }} overview={overview} onOpenStudent={id => { setWatched(id); setTab("overview"); setOpen(true); }} />
    {watched && <StudentProgressSheet academyId={academy.id} recordId={watched} base={href("/app")} tab={tab} onTabChange={setTab} open={open} onOpenChange={setOpen} recordLink />}
  </>;
}
