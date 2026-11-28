import { useState } from "react";
import { Button } from "../src/components/ui/button";
import { HomeView } from "../src/modules/home/view";
import type { LiveSession } from "../src/modules/sessions/types";

const session: LiveSession = {
  id: "sample", academyId: "preview", academyName: "Coding Heaven", academySlug: "coding", academicYearId: "year",
  scheduleId: "schedule", scheduleTitle: "Second Secondary · مراجعة البرمجة", scheduleKind: "recurring", audience: "group",
  groupId: "group", groupName: "Scientific A", levelId: "secondary-2", levelName: "Second Secondary", trackId: "track", trackName: "Scientific",
  mandatory: true, location: "Main hall", state: "live", startedAt: "2026-10-29T14:00:00Z", startedBy: "teacher", startedByName: "Yassin Tamer",
  autoEndAt: "2026-10-29T16:00:00Z", metadataVersion: 1, rosterCount: 24,
};
export function HomeExample({ state }: { state: string }) {
  const [retried, setRetried] = useState(false);
  const query = <T,>(data: T) => ({ data: state === "loading" || (state === "error" && !retried) ? undefined : data, isPending: state === "loading", isFetching: state === "loading", error: state === "error" && !retried ? new Error("Check your connection and try again.") : null, refetch: async () => { setRetried(true); } });
  const data = {
    year: 2026, asOf: '2026-10-29T12:00:00Z', attentionCount: state === 'empty' ? 0 : 3,
    students: {total: 120, online: 32, levels: [{id:'secondary-2',name:'Second Secondary',total:76,online:24},{id:'preparatory-3',name:'Third Preparatory',total:44,online:8}]},
    attention: state === 'empty' ? [] : [{kind:'attendance' as const,id:'a',title:'Scientific A · Monday class',amount:1},{kind:'review' as const,id:'b',title:'C++ fundamentals · مراجعة البرمجة',amount:1},{kind:'assignment' as const,id:'c',title:'Loops and conditions',amount:6}],
    today: [{id:'s',title:'Scientific A',location:'Main hall',startsAt:'16:00:00',endsAt:'17:30:00'},{id:'s2',title:'Literature B',location:'Room 2',startsAt:'18:00:00',endsAt:'19:30:00'}],
    // The empty state reports every section with nothing in it, so each card shows its empty state.
    attendance: Array.from({ length: 12 }, (_, index) => {
      const week = new Date(Date.UTC(2026, 7, 9 + index * 7)).toISOString().slice(0, 10);
      if (state === 'empty') return { week, sessions: 0, attended: 0, counted: 0, present: 0, late: 0, absent: 0, excused: 0, added: 0 };
      const present = 140 + (index * 37) % 60, late = 8 + index % 5, absent = 20 + (index * 13) % 15, excused = 4 + index % 3;
      return { week, sessions: 14 + index % 4, attended: present + late, counted: present + late + absent, present, late, absent, excused, added: index % 4 };
    }),
    watch: state === 'empty' ? [] : [
      {id:'r1',name:'Nour Ali',level:'Second Secondary',score:42,change:-12,trend:[]},
      {id:'r2',name:'Omar Hassan',level:'Third Preparatory',score:61,change:-8,trend:[]},
      {id:'r3',name:'Salma Adel',level:'Second Secondary',score:38,change:null,trend:[]},
    ],
    assignments: state === 'empty' ? [] : Array.from({ length: 12 }, (_, index) => ({ id: `as${index}`, title: `Worksheet ${index + 1}`, at: new Date(Date.UTC(2026, 8, 1 + index * 4, 20, 59)).toISOString(), recipients: 30, marked: 24, average: 45 + (index * 17) % 45, below: index % 5 })),
    recent: state === 'empty' ? [] : [
      {id:'e1',title:'Scientific A · Monday class',startedAt:'2026-10-28T14:00:00Z',finalized:true,attended:22,counted:24},
      {id:'e2',title:'Literature B',startedAt:'2026-10-27T16:00:00Z',finalized:false,attended:17,counted:20},
    ],
  };
  return <HomeView name="Yassin Tamer" actions={<Button asChild size="sm"><a href="/coding/attendance/new">Start session</a></Button>} academyName="Coding Heaven" base="/coding" live={query(state === "empty" ? [] : [session])} overview={query(data)} />;
}
