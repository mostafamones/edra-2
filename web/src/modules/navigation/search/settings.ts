import { publicHref } from "@/lib/routing";
import { isAcademyManager } from "@/modules/academies";

import { canViewStaffItem, findStaffItem, STAFF_MANAGEMENT_NAV, type StaffRole } from "../manifest";
import type { CommandEntry } from "./catalog";

/**
 * Every place inside Settings that search can reach. `target` is the id of the control (or of a SettingsRow, whose
 * label points at it); `open` presses it after scrolling, for buttons that open a stacked page, sheet or dialog.
 * Keywords cover synonyms and Arabic people type; titles stay the visible label where there is one.
 */
type SettingsItem = { page: string; title: string; keywords: string; target?: string; open?: boolean; manager?: boolean };

const PROFILE = "/app/manage/academy", STRUCTURE = "/app/manage/academy/structure", OWNERSHIP = "/app/manage/ownership";
const TEAM = "/app/manage/team", MEMBERSHIP = "/app/manage/membership", ACCOUNT = "/app/manage/account";
const PREFERENCES = "/app/manage/preferences", SECURITY = "/app/manage/security", STUDENTS = "/app/manage/enrollment";
const REGISTRATIONS = "/app/manage/bookings", COUPONS = "/app/manage/access", NOTIFICATIONS = "/app/manage/notifications";

export const SETTINGS_ITEMS: readonly SettingsItem[] = [
  // Profile
  { page: PROFILE, title: "Academy name", target: "academy-name", keywords: "rename academy title school center institute اسم الأكاديمية اسم السنتر" },
  { page: PROFILE, title: "Academy icon", keywords: "logo emblem symbol change logo picture أيقونة لوجو الشعار" },
  { page: PROFILE, title: "Academy banner", keywords: "cover header image artwork background banner color غلاف البانر صورة الغلاف" },
  { page: PROFILE, title: "Public profile link", keywords: "url web address slug goedra academy link رابط لينك" },
  { page: PROFILE, title: "Subject", target: "academy-subject", keywords: "course specialty field discipline topic المادة التخصص" },
  { page: PROFILE, title: "Academy phone", target: "academy-phone", keywords: "telephone mobile contact number hotline call رقم التليفون الموبايل" },
  { page: PROFILE, title: "Academy WhatsApp", target: "academy-whatsapp", keywords: "whatsapp number wa contact chat واتساب رقم الواتساب" },
  { page: PROFILE, title: "Contact & links", keywords: "social media facebook instagram tiktok location map address add link تواصل روابط فيسبوك انستجرام تيك توك لوكيشن" },
  // Structure
  { page: STRUCTURE, title: "Academic year", target: "year-learning", keywords: "school year start year begin year student learning السنة الدراسية العام الدراسي" },
  { page: STRUCTURE, title: "Levels", keywords: "grades stages preparatory secondary add level offer level stop offering remove level المستويات الصفوف إعدادي ثانوي" },
  { page: STRUCTURE, title: "Tracks", keywords: "streams branches scientific literature add track rename track remove track المسارات الشعبة علمي أدبي" },
  // Ownership
  { page: OWNERSHIP, title: "Transfer ownership", keywords: "owner change owner hand over new owner نقل الملكية تغيير المالك" },
  { page: OWNERSHIP, title: "Delete academy", keywords: "remove academy close academy danger zone permanently delete احذف الأكاديمية حذف السنتر" },
  // Team
  { page: TEAM, title: "Team members", keywords: "staff people instructors admins roster employees الفريق الموظفين المدرسين" },
  { page: TEAM, title: "Invite staff", target: "invite-staff", open: true, manager: true, keywords: "add staff add instructor add admin new member hire invitation دعوة ضيف موظف مدرس جديد" },
  { page: TEAM, title: "Staff invitations", manager: true, keywords: "pending invites invitation link revoke invitation copy link الدعوات" },
  { page: TEAM, title: "Change staff role", manager: true, keywords: "promote demote make admin head admin permissions صلاحية ترقية" },
  { page: TEAM, title: "Suspend staff access", manager: true, keywords: "block disable restore access lock out وقف الحساب" },
  { page: TEAM, title: "Remove staff member", manager: true, keywords: "kick fire delete member offboard شيل موظف" },
  { page: TEAM, title: "Announcement audience", manager: true, keywords: "instructor announcements who gets announcements جمهور الإعلانات" },
  // Membership
  { page: MEMBERSHIP, title: "Your academies", keywords: "membership switch academy my academies leave academy الأكاديميات بدّل الأكاديمية" },
  // Account
  { page: ACCOUNT, title: "Profile picture", target: "profile-picture", keywords: "avatar photo image upload headshot الصورة الشخصية" },
  { page: ACCOUNT, title: "Full name", target: "full-name", keywords: "name rename legal name الاسم الاسم الكامل" },
  { page: ACCOUNT, title: "Display name", target: "display-name", keywords: "nickname preferred name alias shown name اسم العرض اللقب" },
  { page: ACCOUNT, title: "AI assistants", target: "ai-assistants", keywords: "chatgpt claude gemini mcp ai connect assistant connections disconnect الذكاء الاصطناعي مساعد" },
  { page: ACCOUNT, title: "MCP server address", target: "mcp-server", keywords: "server url endpoint connector copy address رابط السيرفر" },
  // Preferences
  { page: PREFERENCES, title: "Theme", target: "theme", keywords: "dark mode light mode appearance color scheme night system الوضع الداكن المظهر ثيم" },
  { page: PREFERENCES, title: "Time format", target: "time-format", keywords: "12-hour 24-hour clock am pm نظام الساعة" },
  { page: PREFERENCES, title: "Week starts on", target: "week-start", keywords: "first day of week calendar sunday monday saturday بداية الأسبوع" },
  { page: PREFERENCES, title: "Desktop notifications", target: "notifications", keywords: "alerts push browser notifications sound الإشعارات التنبيهات" },
  { page: PREFERENCES, title: "Message notifications", target: "desktop-messages", keywords: "chat alerts new messages desktop إشعارات الرسائل" },
  { page: PREFERENCES, title: "Mention notifications", target: "desktop-mentions", keywords: "tagged mentioned alerts منشن" },
  { page: PREFERENCES, title: "Added to a concern", target: "desktop-added", keywords: "concern alerts added notification اتضفت" },
  // Security
  { page: SECURITY, title: "Phone number", target: "login_phone-change", keywords: "login phone sign in number mobile change number رقم الموبايل رقم الدخول" },
  { page: SECURITY, title: "Password", target: "password", keywords: "change password reset password credentials كلمة السر الباسورد" },
  { page: SECURITY, title: "Delete account", target: "delete-account", keywords: "remove account close account erase احذف حسابي" },
  // Students
  { page: STUDENTS, title: "Accept new students", target: "enrollment-open", keywords: "online enrollment open registration join sign up قبول طلاب فتح التسجيل" },
  { page: STUDENTS, title: "Invite link", target: "invite-link", keywords: "enrollment link join link copy reset link student invite لينك التسجيل رابط الدعوة" },
  { page: STUDENTS, title: "Use student codes", target: "student-codes-enabled", keywords: "student code id enable codes كود الطالب الأكواد" },
  { page: STUDENTS, title: "Code formats", target: "student-code-formats", open: true, keywords: "code pattern prefix digits per level generate codes bulk codes numbering صيغة الكود توليد الأكواد" },
  { page: STUDENTS, title: "Retired codes", target: "student-retired-codes", open: true, keywords: "old codes removed codes replaced history الأكواد القديمة" },
  { page: STUDENTS, title: "Accept registrations", target: "booking-open", keywords: "booking form open booking registration on off قبول التسجيلات فتح الحجز" },
  { page: STUDENTS, title: "Booking link", target: "booking-link", keywords: "registration link form link copy reset link لينك الحجز رابط التسجيل" },
  { page: STUDENTS, title: "Booking form preview", target: "booking-preview", keywords: "preview form see form معاينة الفورم" },
  { page: STUDENTS, title: "Student type", target: "booking-type", keywords: "in person online attendance mode participation حضوري أونلاين" },
  { page: STUDENTS, title: "Levels and groups", target: "booking-offerings", open: true, keywords: "offerings booking levels groups tracks offered المستويات والمجموعات الجروبات" },
  { page: STUDENTS, title: "Registration without a group", target: "booking-no-group", keywords: "no group ungrouped optional group بدون مجموعة" },
  // Registrations
  { page: REGISTRATIONS, title: "Registrations", keywords: "bookings sign ups new students booked التسجيلات الحجوزات" },
  // Coupons
  { page: COUPONS, title: "New coupon batch", target: "coupon-new-batch", open: true, keywords: "generate coupons create codes bulk coupons كوبونات جديدة اعمل كوبونات" },
  { page: COUPONS, title: "Coupon types", target: "coupon-types-title", keywords: "tickets copy next code coupon categories أنواع الكوبونات" },
  { page: COUPONS, title: "Manage coupon types", target: "coupon-types-manage", open: true, manager: true, keywords: "add type rename type prefix color delete type إدارة أنواع الكوبونات" },
  { page: COUPONS, title: "Coupon batches", keywords: "batches unused codes coupon history الدفعات سجل الكوبونات" },
  // Parent notifications
  { page: NOTIFICATIONS, title: "WhatsApp updates", manager: true, keywords: "parent updates academic updates whatsapp notifications واتساب إشعارات أولياء الأمور" },
  { page: NOTIFICATIONS, title: "WhatsApp sender", target: "parent-sender", manager: true, keywords: "sender number own account edra provider المرسل رقم الإرسال" },
  { page: NOTIFICATIONS, title: "Connect your WhatsApp account", target: "whatsapp-connect", open: true, manager: true, keywords: "own whatsapp business cloud api token connect number ربط الواتساب حسابي" },
  { page: NOTIFICATIONS, title: "Direct send", target: "direct-send", manager: true, keywords: "send directly whatsapp account الإرسال المباشر" },
  { page: NOTIFICATIONS, title: "Delivery receipts", manager: true, keywords: "webhook callback url verify token receipts إيصالات التسليم الويب هوك" },
  { page: NOTIFICATIONS, title: "Message log", keywords: "sent messages parent messages history failed retry resend سجل الرسائل" },
];

/** Settings entries this member may open; choosing one brings its control into view, or presses it when `open`. */
export function settingsEntries(slug: string | undefined, role: StaffRole | null): CommandEntry[] {
  if (!slug) return [];
  return SETTINGS_ITEMS.flatMap((item) => {
    const page = findStaffItem(item.page);
    if (!page || !canViewStaffItem(page, role) || (item.manager && !(role && isAcademyManager(role)))) return [];
    const label = STAFF_MANAGEMENT_NAV.flatMap((group) => group.items).find((entry) => entry.href === item.page)?.label ?? page.label;
    return [{
      title: item.title, href: publicHref(item.page, slug), group: "Settings", detail: label, keywords: `${label} ${item.keywords}`,
      ...(item.target ? { target: { id: item.target, open: item.open } } : {}),
    }];
  });
}
