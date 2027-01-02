import { allStudentItems, STAFF_PERSONAL_ITEMS, STAFF_CREATE_ITEMS, STAFF_GROUPS, canViewStaffItem, type StaffRole } from "../manifest";
import { STAFF_SIDEBAR_ICONS, STUDENT_SIDEBAR_ICONS, type SidebarIcon } from "../sidebar-icons";
import { onboardingHref, publicHref } from "@/lib/routing";
import type { CommandIcon } from "./icons";
import type { SettingsTarget } from "../use-settings-target";
import { searchScore } from "@/lib/search";

export type CommandEntry = { title: string; href: string; group: string; icon?: CommandIcon | SidebarIcon; keywords?: string; detail?: string; target?: SettingsTarget; command?: "start-session" | "switch-academy" | "sign-out" | "structured" };
export function commandEntries(platform: "staff" | "student", slug: string | undefined, role: StaffRole | null): CommandEntry[] {
  if (platform === "student") return allStudentItems().map(item => ({ title: item.label, href: publicHref(item.href), group: "Pages", icon: STUDENT_SIDEBAR_ICONS[item.href] ?? item.icon }));
  const pages = STAFF_GROUPS.flatMap(group => group.items.flatMap(item => [item, ...(item.children ?? [])]));
  return [
    ...(slug ? pages.filter(item => canViewStaffItem(item, role)).map(item => {
      // Manage has no page of its own; it opens Profile.
      const target = item.href === "/app/manage" ? "/app/manage/academy" : item.href;
      return {
        title: item.label, href: publicHref(target, slug), group: "Pages", icon: STAFF_SIDEBAR_ICONS[target] ?? item.icon,
        ...(item.href === "/app/schedules" ? { keywords: "schedules attendance classes" } : {}),
        ...(item.href === "/app/assessments" ? { keywords: "assignments exams homework" } : {}),
      };
    }) : []),
    ...STAFF_PERSONAL_ITEMS.filter(item => slug || item.href === "/app/manage/account").map(item => ({ title: item.label, href: publicHref(item.href, slug), group: "Pages", icon: STAFF_SIDEBAR_ICONS[item.href] ?? item.icon })),
    ...(slug ? STAFF_CREATE_ITEMS.filter(item => canViewStaffItem(item, role)).map(item => ({
      title: ["Assignment", "Exam"].includes(item.label) ? `Create ${item.label.toLowerCase()}` : item.label, href: publicHref(item.href, slug), group: "Actions",
      icon: item.icon,
      ...(item.href === "/app/schedules?start=open" ? { command: "start-session" as const, keywords: "class begin attendance schedule audience حصة بدء ابدا ابدأ حضور" } : {}),
    })) : []),
  ];
}
export function filteredCommands(entries: CommandEntry[], query: string) {
  const score = (item: CommandEntry) => searchScore(item.title, query) ?? searchScore(`${item.title} ${item.keywords ?? ""}`, query);
  return entries.filter(item => score(item) !== null).sort((a, b) => (score(b) ?? 0) - (score(a) ?? 0));
}

/** Personal commands; account ones open the settings page focused on that control (see AccountSettings). */
export function accountEntries(platform: "staff" | "student", slug: string | undefined, options: { switchable: boolean; createAcademy: boolean }): CommandEntry[] {
  // Staff academy settings are split across Account, Preferences and Security; the global /account page and the
  // student profile hold them all.
  const pageHref = (page: "account" | "preferences" | "security") => platform === "student" ? publicHref("/learn/profile")
    : publicHref(slug ? `/app/manage/${page}` : "/app/manage/account", slug);
  const item = (title: string, target: string, icon: CommandIcon, keywords?: string, page: "account" | "preferences" | "security" = "account"): CommandEntry => ({ title, href: `${pageHref(page)}#${target}`, group: "Account", icon, keywords });
  return [
    ...(options.switchable ? [{ title: "Switch academy", href: "#switch-academy", group: "Account", icon: "switchAcademy" as const, command: "switch-academy" as const, keywords: "change academy" }] : []),
    ...(options.createAcademy ? [{ title: "Create academy", href: onboardingHref("academy/create"), group: "Account", icon: "createAcademy" as const, keywords: "new academy" }] : []),
    item("Change profile picture", "profile-picture", "picture", "avatar photo image upload"),
    item("Change name", "full-name", "name", "display name rename"),
    item("Change time format", "time-format", "time", "12-hour 24-hour clock", "preferences"),
    item("Change phone number", "login_phone-change", "phone", "account phone login mobile", "security"),
    ...(platform === "student" ? [item("Change parent phone", "parent_phone-change", "parentPhone", "guardian")] : []),
    item("Change password", "password", "password", "security", "security"),
    item("Delete account", "delete-account", "deleteAccount", "remove", "security"),
    { title: "Sign out", href: "#sign-out", group: "Account", icon: "signOut", command: "sign-out", keywords: "log out logout" },
  ];
}
