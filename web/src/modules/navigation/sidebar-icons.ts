import type { ComponentProps } from "react";
import type { HugeiconsIcon } from "@hugeicons/react";
import {
  AssignmentsIcon,
  Book02Icon,
  Building03Icon,
  Calendar03Icon,
  ChartHistogramIcon,
  CheckListIcon,
  Crown02Icon,
  FolderLibraryIcon,
  Home07Icon,
  IdentityCardIcon,
  Message01Icon,
  Note01Icon,
  Notification01Icon,
  PlugSocketIcon,
  Structure01Icon,
  StudentsIcon,
  Task01Icon,
  TeachingIcon,
  Ticket01Icon,
  UserAdd01Icon,
  UserCircleIcon,
  UserGroupIcon,
} from "@hugeicons/core-free-icons";

export type SidebarIcon = ComponentProps<typeof HugeiconsIcon>["icon"];

export const STAFF_SIDEBAR_ICONS: Record<string, SidebarIcon> = {
  "/app": Home07Icon,
  "/app/calendar": Calendar03Icon,
  "/app/students": StudentsIcon,
  "/app/students?groups=open": UserGroupIcon,
  "/app/schedules": TeachingIcon,
  "/app/content": FolderLibraryIcon,
  "/app/assessments": AssignmentsIcon,
  "/app/question-bank": CheckListIcon,
  "/app/marking": CheckListIcon,
  "/app/results": ChartHistogramIcon,
  "/app/manage": Building03Icon,
  "/app/manage/academy": Building03Icon,
  "/app/manage/academy/structure": Structure01Icon,
  "/app/manage/team": UserGroupIcon,
  "/app/manage/ownership": Crown02Icon,
  "/app/manage/enrollment": UserAdd01Icon,
  "/app/manage/bookings": Task01Icon,
  "/app/manage/access": Ticket01Icon,
  "/app/manage/notifications": Notification01Icon,
  "/app/manage/messages": Message01Icon,
  "/app/manage/integrations": PlugSocketIcon,
  "/app/manage/account": UserCircleIcon,
  "/app/manage/membership": IdentityCardIcon,
};

export const STUDENT_SIDEBAR_ICONS: Record<string, SidebarIcon> = {
  "/learn": Home07Icon,
  "/learn/calendar": Calendar03Icon,
  "/learn/lessons": Book02Icon,
  "/learn/assignments": AssignmentsIcon,
  "/learn/exams": Note01Icon,
  "/learn/profile": UserCircleIcon,
};
