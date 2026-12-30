import {
  AiBrain01Icon, AiChat02Icon, AssignmentsIcon, BookOpen01Icon, Calendar03Icon, ChampionIcon, CodeIcon, FolderLibraryIcon,
  GameController01Icon, StudentsIcon, TeachingIcon, LibraryIcon,
} from "@hugeicons/core-free-icons";

export type Entry = { title: string; detail: string; icon: typeof StudentsIcon; href: string };

export const features: Entry[] = [
  { title: "Student records", detail: "See attendance and marks together.", icon: StudentsIcon, href: "/#students" },
  { title: "Live attendance", detail: "Scan student codes at the door.", icon: TeachingIcon, href: "/#attendance" },
  { title: "Lessons", detail: "Schedule videos, files and practice.", icon: FolderLibraryIcon, href: "/#learning" },
  { title: "Assignments & exams", detail: "Grade online and on paper.", icon: AssignmentsIcon, href: "/#assessments" },
  { title: "Class schedules", detail: "Plan recurring and one-off classes.", icon: Calendar03Icon, href: "/#attendance" },
  { title: "Question bank", detail: "Reuse questions across exams.", icon: LibraryIcon, href: "/#assessments" },
];

export const mobile: Entry[] = [
  { title: "Edra for staff", detail: "Take attendance, grade paper exams and send class announcements.", icon: TeachingIcon, href: "/#instructors" },
  { title: "Edra Student", detail: "Join your academy, pick up a lesson and check assignments and results.", icon: StudentsIcon, href: "/#students-app" },
];

export const future: Entry[] = [
  { title: "Live quiz games", detail: "Turn class questions into multiplayer rounds with power-ups.", icon: GameController01Icon, href: "/#games" },
  { title: "Leaderboards & streaks", detail: "Compete across academies and keep a daily five-question streak with friends.", icon: ChampionIcon, href: "/#streaks" },
  { title: "Student AI", detail: "Find a lesson or get a quick explanation based on your own classes.", icon: AiChat02Icon, href: "/#student-ai" },
  { title: "Study buddy", detail: "Build a study schedule around all your subjects and deadlines.", icon: BookOpen01Icon, href: "/#study-buddy" },
  { title: "Teacher AI", detail: "Create exams from your question bank and edit printable papers through chat.", icon: AiBrain01Icon, href: "/#teacher-ai" },
  { title: "Interactive coding", detail: "Pause a lesson, change the code and run it yourself.", icon: CodeIcon, href: "/#coding" },
];
