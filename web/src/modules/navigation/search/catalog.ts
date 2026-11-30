import { allStudentItems, STAFF_ACCOUNT, STAFF_CREATE_ITEMS, STAFF_GROUPS, canViewStaffItem, type NavIcon, type StaffRole } from "../manifest";
import { publicHref } from "@/lib/routing";
import { searchScore } from "@/lib/search";

export type CommandEntry = { title: string; href: string; group: string; icon?: NavIcon; keywords?: string; command?: "start-session" };
export function commandEntries(platform: "staff" | "student", slug: string | undefined, role: StaffRole | null): CommandEntry[] {
  if (platform === "student") return allStudentItems().map(item => ({ title: item.label, href: publicHref(item.href), group: "Pages", icon: item.icon }));
  const pages = STAFF_GROUPS.flatMap(group => group.items.flatMap(item => [item, ...(item.children ?? [])]));
  return [
    ...(slug ? pages.filter(item => canViewStaffItem(item, role)).map(item => ({
      // Manage has no page of its own; it opens Profile.
      title: item.label, href: publicHref(item.href === "/app/manage" ? "/app/manage/academy" : item.href, slug), group: "Pages", icon: item.icon,
      ...(item.href === "/app/assessments" ? { keywords: "assignments quizzes exams homework" } : {}),
    })) : []),
    { title: STAFF_ACCOUNT.label, href: publicHref(STAFF_ACCOUNT.href, slug), group: "Pages", icon: STAFF_ACCOUNT.icon },
    ...(slug ? STAFF_CREATE_ITEMS.filter(item => canViewStaffItem(item, role)).map(item => ({
      title: ["Assignment", "Quiz", "Exam"].includes(item.label) ? `Create ${item.label.toLowerCase()}` : item.label, href: publicHref(item.href, slug), group: "Actions",
      icon: item.icon,
      ...(item.href === "/app/schedules?start=open" ? { command: "start-session" as const, keywords: "class begin attendance schedule audience حصة بدء ابدا ابدأ حضور" } : {}),
    })) : []),
  ];
}
export function filteredCommands(entries: CommandEntry[], query: string) {
  const score = (item: CommandEntry) => searchScore(item.title, query) ?? searchScore(`${item.title} ${item.keywords ?? ""}`, query);
  return entries.filter(item => score(item) !== null).sort((a, b) => (score(b) ?? 0) - (score(a) ?? 0));
}
