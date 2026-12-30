import { lazyModule, lazyScreen } from './lazyScreen.tsx'

// Destination screens load on first use. Every module here is reached only through `import()`, so Home (the initial
// page) does not initialize Teaching, Learning, Students, Concerns or the account pages; `lazyBoundaries.test.ts`
// keeps them off the static import graph. Models, navigators and data prefetch stay with the shell (eager): reading
// ahead never needs a screen's code, and loading code never reads data.
//
// Keep each specifier a literal with its extension: Metro resolves `import()` statically (platform files such as
// `.ios.tsx` still apply), and TypeScript checks the picked export.

const teaching = lazyModule(() => import('../features/teaching/TeachingScreen.tsx'))
const teachingPage = lazyModule(() => import('../features/teaching/TeachingPage.tsx'))
const sessionLessons = lazyModule(() => import('../features/teaching/SessionLessons.tsx'))
const session = lazyModule(() => import('../features/sessions/screens/SessionScreen.tsx'))
const learning = lazyModule(() => import('../features/learning/LearningScreen.tsx'))
const learningRoutes = lazyModule(() => import('../features/learning/routes.tsx'))
const assignments = lazyModule(() => import('../features/assignments/AssignmentsScreen.tsx'))
const workspace = lazyModule(() => import('../features/assignments/WorkspaceScreen.tsx'))
const students = lazyModule(() => import('../features/students/StudentsScreen.tsx'))
const studentsActions = lazyModule(() => import('../features/students/StudentsActions.tsx'))
const studentProfile = lazyModule(() => import('../features/students/StudentProfile.tsx'))
const studentForm = lazyModule(() => import('../features/students/StudentForm.tsx'))
const coupons = lazyModule(() => import('../features/coupons/routes.tsx'))
const concerns = lazyModule(() => import('../features/concerns/ConcernsScreen.tsx'))
const concernRoutes = lazyModule(() => import('../features/concerns/routes.tsx'))
const announcements = lazyModule(() => import('../features/announcements/AnnouncementsScreen.tsx'))
const conversation = lazyModule(() => import('../features/home/ConversationScreen.tsx'))
const settings = lazyModule(() => import('../features/home/SettingsScreen.tsx'))
const editProfile = lazyModule(() => import('../features/account/EditProfileScreen.tsx'))
const phone = lazyModule(() => import('../features/account/PhoneScreen.tsx'))
const notifications = lazyModule(() => import('../features/account/NotificationsScreen.tsx'))
const deleteAccount = lazyModule(() => import('../features/account/DeleteAccountScreen.tsx'))

export const TeachingScreen = lazyScreen(teaching, (m) => m.TeachingScreen)
export const TeachingPageScreen = lazyScreen(teachingPage, (m) => m.TeachingPageScreen)
export const SessionLessons = lazyScreen(sessionLessons, (m) => m.SessionLessons)
export const SessionScreen = lazyScreen(session, (m) => m.SessionScreen)

export const LearningScreen = lazyScreen(learning, (m) => m.LearningScreen)
export const LearningRouteScreen = lazyScreen(learningRoutes, (m) => m.LearningRouteScreen)
export const ExamWorkspaceRoute = lazyScreen(learningRoutes, (m) => m.ExamWorkspaceRoute)
export const AssignmentsScreen = lazyScreen(assignments, (m) => m.AssignmentsScreen)
export const WorkspaceScreen = lazyScreen(workspace, (m) => m.WorkspaceScreen)

export const StudentsScreen = lazyScreen(students, (m) => m.StudentsScreen)
export const StudentsActions = lazyScreen(studentsActions, (m) => m.StudentsActions, { inline: true })
export const StudentProfile = lazyScreen(studentProfile, (m) => m.StudentProfile)
export const StudentForm = lazyScreen(studentForm, (m) => m.StudentForm)
export const CouponRouteScreen = lazyScreen(coupons, (m) => m.CouponRouteScreen)

export const ConcernsScreen = lazyScreen(concerns, (m) => m.ConcernsScreen)
export const ConcernRouteScreen = lazyScreen(concernRoutes, (m) => m.ConcernRouteScreen)
export const ConversationRoute = lazyScreen(concernRoutes, (m) => m.ConversationRoute)
export const ComposeButton = lazyScreen(concernRoutes, (m) => m.ComposeButton, { inline: true })

export const AnnouncementsScreen = lazyScreen(announcements, (m) => m.AnnouncementsScreen)
export const ConversationScreen = lazyScreen(conversation, (m) => m.ConversationScreen)
export const SettingsScreen = lazyScreen(settings, (m) => m.SettingsScreen)
export const EditProfileScreen = lazyScreen(editProfile, (m) => m.EditProfileScreen)
export const PhoneScreen = lazyScreen(phone, (m) => m.PhoneScreen)
export const NotificationsScreen = lazyScreen(notifications, (m) => m.NotificationsScreen)
export const DeleteAccountScreen = lazyScreen(deleteAccount, (m) => m.DeleteAccountScreen)

