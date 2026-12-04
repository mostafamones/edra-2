import { IconFlagFilled, IconLoader2, IconSend } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, useSidebar,
} from "@/components/ui/sidebar";

import type { AnsweringSnapshot } from "../answering/controller";
import type { StudentExamQuestion } from "../types";
import { StudentExamNavigator } from "./navigator";

type Props = {
  state: AnsweringSnapshot;
  questions: StudentExamQuestion[];
  unanswered: number;
  flagged: ReadonlySet<string>;
  conflicts: ReadonlySet<string>;
  answered: (questionId: string) => boolean;
  disabled: boolean;
  submitting: boolean;
  onSelect: (questionId: string) => void;
  onSubmit: () => void;
  action?: React.ReactNode;
};

/** The exam's question map: progress, the numbered navigator and Submit. Title, time and save state live in the header. */
export function StudentExamSidebar({ state, questions, unanswered, flagged, conflicts, answered, disabled, submitting, onSelect, onSubmit, action }: Props) {
  const { setOpenMobile } = useSidebar();
  const done = questions.length - unanswered;
  const flaggedCount = questions.filter((question) => flagged.has(question.id)).length;
  // Stretch with the fixed insets, overriding the dev preview frame's offset for its bar (the exam covers it).
  return (
    <Sidebar variant="inset" className="top-0! h-auto!">
      <SidebarHeader className="gap-2 p-4">
        <div className="flex justify-between text-sm">
          <span className="font-medium">Answered</span>
          <span className="text-muted-foreground tabular-nums">{done} / {questions.length}</span>
        </div>
        <Progress value={questions.length ? (done / questions.length) * 100 : 0} aria-label="Answered" />
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <Stat label="Left" value={unanswered} />
          <Stat label="Flagged" value={flaggedCount} icon={<IconFlagFilled className="size-3.5 text-amber-500" aria-hidden="true" />} />
        </dl>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="px-4">
          <SidebarGroupLabel className="px-0">Questions</SidebarGroupLabel>
          <SidebarGroupContent className="pt-1">
            <StudentExamNavigator disabled={disabled} questions={questions} currentId={state.currentId} answered={answered}
              conflicts={conflicts} flagged={flagged} onSelect={(id) => { onSelect(id); setOpenMobile(false); }} />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-4">
        {action}
        <Button className="w-full" size="lg" disabled={disabled} onClick={() => { setOpenMobile(false); onSubmit(); }}>
          {submitting ? <IconLoader2 className="animate-spin" /> : <IconSend />}Submit exam
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}

function Stat({ label, value, icon }: { label: string; value: number; icon?: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2">
      <dt className="flex items-center gap-1 text-muted-foreground">{icon}{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
