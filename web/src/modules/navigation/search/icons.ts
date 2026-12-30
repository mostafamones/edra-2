import { ArrowDataTransferHorizontalIcon, BookOpen01Icon, Building03Icon, Calendar03Icon, Call02Icon, ChartHistogramIcon, CheckListIcon, Clock01Icon, Crown02Icon, Delete02Icon, File01Icon, FileEditIcon, FolderLibraryIcon, Home01Icon, IdentityCardIcon, Image01Icon, LockPasswordIcon, Logout01Icon, Megaphone01Icon, Notification03Icon, PlayIcon, PlusSignIcon, School01Icon, Search01Icon, SecurityLockIcon, SlidersHorizontalIcon, Settings01Icon, SmartPhone01Icon, Ticket01Icon, UserAdd01Icon, UserCircleIcon, UserEditIcon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { WhatsappOutlineIcon } from "@/components/shared/brands/outline";
import type { NavIcon } from "../manifest";
import type { SidebarIcon } from "../sidebar-icons";

const icons = {
  overview: Home01Icon, calendar: Calendar03Icon, schedules: Calendar03Icon, sessions: PlayIcon,
  attendance: CheckListIcon, students: UserGroupIcon, groups: UserGroupIcon, bookings: Calendar03Icon,
  review: Search01Icon, content: FolderLibraryIcon, assignments: FileEditIcon,
  questionBank: CheckListIcon, exams: File01Icon, marking: CheckListIcon, results: ChartHistogramIcon,
  whatsapp: WhatsappOutlineIcon, announcements: Megaphone01Icon, access: Ticket01Icon, settings: Settings01Icon, academy: Building03Icon,
  structure: School01Icon, studentCodes: Ticket01Icon, studentEnrollment: UserAdd01Icon, team: UserGroupIcon,
  notifications: Notification03Icon, account: UserCircleIcon, preferences: SlidersHorizontalIcon, security: SecurityLockIcon, ownership: Crown02Icon, membership: IdentityCardIcon, learning: BookOpen01Icon,
  picture: Image01Icon, name: UserEditIcon, time: Clock01Icon, phone: SmartPhone01Icon, parentPhone: Call02Icon,
  password: LockPasswordIcon, deleteAccount: Delete02Icon, signOut: Logout01Icon, switchAcademy: ArrowDataTransferHorizontalIcon, createAcademy: PlusSignIcon,
} satisfies Record<NavIcon, typeof Home01Icon> & Record<string, typeof Home01Icon>;

export type CommandIcon = keyof typeof icons;
export function commandIcon(icon?: CommandIcon | SidebarIcon) {
  if (!icon) return Building03Icon;
  return typeof icon === "string" ? icons[icon] : icon;
}
export function recordIcon(label: string) {
  return label === "Students" ? UserGroupIcon : label === "Content lessons" ? BookOpen01Icon : File01Icon;
}
