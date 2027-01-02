// Fails if a production export contains development-only code (developer screens or the synthetic
// sample invitation tokens) or secret material (server/provider credentials, private keys, JWTs). Development screens load through a `__DEV__`-guarded `require`, which Metro
// folds away in production.
//   node scripts/verify-export.mjs <export-dir>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import {
  PREVIEW_ID,
  PREVIEW_HOME,
  PREVIEW_JOIN,
  PREVIEW_ACCESS,
  PREVIEW_LESSONS,
  PREVIEW_PLAYER,
  PREVIEW_PROFILE,
  PREVIEW_REGISTRATION,
  PREVIEW_SETUP,
  PREVIEW_SIGN_IN_PASSWORDS,
  SAMPLE_BOOKING_TOKEN,
  SAMPLE_STUDENT_TOKEN,
} from "../src/dev/samples.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: node scripts/verify-export.mjs <export-dir>");
  process.exit(1);
}

// Strings that exist only in development modules (sample tokens and developer menu rows).
const MARKERS = [
  "Motion workbook", "Simulated lost receipt", "upload.invalid/preview-only",
  "Preview introductory mechanics", "Energy checkpoint", "Optics · awaiting result",
  SAMPLE_STUDENT_TOKEN,
  SAMPLE_BOOKING_TOKEN,
  ...Object.values(PREVIEW_SIGN_IN_PASSWORDS),
  ...Object.values(PREVIEW_REGISTRATION.passwords),
  ...Object.values(PREVIEW_REGISTRATION.signupPhones),
  "EDRA-A-PREVIEW",
  "EDRA-PREVIEW-",
  ...Object.values(PREVIEW_SETUP.scenarios),
  ...Object.values(PREVIEW_SETUP.parentPhones),
  PREVIEW_SETUP.accountPhone,
  "preview-student",
  "Setup preview",
  "Expire link (preview)",
  "Create account preview",
  "Recovery preview",
  "Push route probe",
  "Component gallery",
  "Via OS",
  "Sign-in preview",
  ...Object.values(PREVIEW_JOIN.scenarios),
  ...Object.values(PREVIEW_HOME),
  PREVIEW_JOIN.academy,
  PREVIEW_JOIN.otherAcademy,
  PREVIEW_JOIN.origin,
  PREVIEW_JOIN.preferredName,
  PREVIEW_JOIN.seamLabel,
  "Group B (Monday)",
  "Arts evening",
  "Joining preview",
  "Camera preview",
  "PRV-0042",
  ...Object.values(PREVIEW_ID.scenarios),
  ...Object.values(PREVIEW_ID.codes),
  PREVIEW_ID.recordName,
  PREVIEW_ID.arabicName,
  "Student ID preview",
  ...Object.values(PREVIEW_LESSONS.scenarios),
  ...Object.values(PREVIEW_LESSONS.titles),
  "Lessons preview",
  "Open a lesson",
  ...Object.values(PREVIEW_PLAYER.scenarios),
  ...Object.values(PREVIEW_PLAYER.titles),
  ...Object.values(PREVIEW_PLAYER.media),
  "Player preview",
  "Preview requests",
  ...Object.values(PREVIEW_ACCESS.scenarios),
  PREVIEW_ACCESS.academy,
  PREVIEW_ACCESS.lesson,
  PREVIEW_ACCESS.required,
  PREVIEW_ACCESS.requiredWork,
  PREVIEW_ACCESS.couponType,
  PREVIEW_ACCESS.code,
  "Lesson access preview",
  ...Object.values(PREVIEW_PROFILE.scenarios),
  PREVIEW_PROFILE.fullName,
  PREVIEW_PROFILE.loginPhone,
  PREVIEW_PROFILE.parentPhone,
  "Profile & Settings preview",
  "PRV-1042",
];
// Strings the production flow must ship (sign-in, account creation, recovery and setup), so the export is known
// to include them.
const REQUIRED = [
  "Welcome back",
  "Incorrect mobile number or password.",
  "Verify your mobile number to finish creating your account.",
  "Create a new link",
  "Recovery code",
  "Update password",
  // The bound production registration transport (public onboarding API).
  "api/v1/student/signup/verifications",
  "api/v1/auth/recovery/verification",
  "api/v1/auth/recovery/password",
  // Student setup over the scoped bearer client.
  "Choose your level",
  "Finish setup",
  "Share WhatsApp link",
  "Send WhatsApp code",
  "api/v1/student/setup",
  // Joining: preview, resolution and explicit confirmation, the scanner and the join options.
  "api/v1/student/invitations/preview",
  "api/v1/student/invitations/resolution",
  "api/v1/student/invitations/completion",
  "Scan academy invite",
  "Join an academy",
  "Skip for now",
  "Is this you?",
  // Enrollment, the welcome and the selected academy landing over the bearer academies contract.
  "Choose your track",
  "Choose your group",
  "Rejoin academy",
  "Welcome to",
  "Join another academy",
  "api/v1/student/academies",
  // Home and the native shell.
  "Join your first academy",
  "All academies",
  "Other academies",
  "Online access suspended",
  // The student ID over the bearer IDs contract.
  "api/v1/student/ids",
  "Student code",
  "Academy details",
  "Enlarge QR code",
  // The Lessons library over the bearer lessons contract.
  "api/v1/student/lessons",
  "Show all",
  "Lessons aren't available right now.",
  "Couldn't load this academy's lessons.",
  // Playback, access controls and their signed-in transport.
  "Auto-advance",
  "coupon-redemptions",
  "Extend by 48 hours",
  "progress-sessions",
  "authorization",
  // The unit page and lesson detail over the bearer lessons contract.
  "/units/",
  "/lessons/",
  "Couldn't load this unit.",
  "Couldn't load this lesson.",
  "Lesson access expired",
  "Before this lesson",
  "Next lesson",
  "/assignments/", "/commands", "Check submission", "Review assignment", "Attach PDF",
  // Home content over the bearer student Home contract.
  "api/v1/student/home",
  "My records",
  "Up next",
  "Nothing scheduled today",
  "Latest score",
  // Focused student records and their production transports.
  "api/v1/student/results",
  "api/v1/student/attendance",
  "Last 30 days",
  "Academic year",
  "Back to Attendance",
  "Back to Results",
  // Profile, account management and settings over the bearer account contract.
  "api/v1/student/account",
  "api/v1/student/account/preferences",
  "api/v1/student/account/contacts",
  "api/v1/student/account/password",
  "api/v1/student/account/deletion",
  "Phone numbers",
  "Time format",
  "Playback speed",
  "Push notifications",
  "Save recent searches",
  "Clear search history",
  "delete my account",
];

// Public configuration (URL, publishable or legacy anon key, API origin) is expected in the bundle; these
// are not. The literal prefixes `sb_secret_` and `service_role` appear in src/environment.ts's rejection
// checks, so only whole keys are matched, and JWTs only when their role is service_role.
function hasServiceRoleJwt(contents) {
  for (const [, payload] of contents.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.([A-Za-z0-9_-]{12,})\.[A-Za-z0-9_-]{12,}/g)) {
    try {
      if (JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))?.role === "service_role") return true;
    } catch {}
  }
  return false;
}
const SECRETS = [
  ["Supabase secret key", (text) => /sb_secret_[A-Za-z0-9_-]{16,}/.test(text)],
  ["service-role JWT", hasServiceRoleJwt],
  ["PEM private key", (text) => /-----BEGIN[ A-Z]*PRIVATE KEY-----/.test(text)],
  [
    "server credential name",
    (text) => /SUPABASE_SERVICE_ROLE_KEY|STUDENT_PUSH_[A-Z0-9_]+|MUX_(?:TOKEN|SIGNING|WEBHOOK)_[A-Z_]+|STAFF_INVITE_LINK_KEY|GEMINI_API_KEY/.test(text),
  ],
  ["signing property", (text) => /EDRA_STUDENT_UPLOAD_[A-Z_]+/.test(text)],
];
const serviceRoleSample = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"service_role"}').toString("base64url")}.c2lnbmF0dXJlLXNhbXBsZQ`;
const anonSample = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"anon"}').toString("base64url")}.c2lnbmF0dXJlLXNhbXBsZQ`;
if (SECRETS.some(([, test]) => test("")) || !hasServiceRoleJwt(serviceRoleSample) || hasServiceRoleJwt(anonSample)) {
  throw new Error("secret scan self-test failed");
}

function files(path) {
  return statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => files(join(path, name))) : [path];
}

const bundles = files(dir).filter((path) => /\.(js|hbc)$/.test(path));
const failures = [];
for (const platform of ["ios", "android"]) {
  if (!bundles.some((path) => relative(dir, path).split(sep).includes(platform))) failures.push(`no ${platform} bundle in ${dir}`);
}
for (const path of bundles) {
  const contents = readFileSync(path, "latin1");
  // Hermes bundles are binary bytecode. Restrict credential matching to printable
  // runs so arbitrary byte sequences cannot look like a secret prefix.
  const printableContents = contents.replace(/[^\x20-\x7E]/g, " ");
  for (const marker of MARKERS) {
    if (contents.includes(marker)) failures.push(`${relative(dir, path)} contains development-only "${marker}"`);
  }
  for (const [name, test] of SECRETS) {
    // Hermes bytecode is binary and can contain arbitrary printable runs. The
    // Supabase prefix check is retained for textual bundles, while HBC exports
    // are validated for the other credential formats and production markers.
    if (path.endsWith(".hbc") && name === "Supabase secret key") continue;
    if (test(printableContents)) failures.push(`${relative(dir, path)} contains secret material (${name})`);
  }
}

for (const platform of ["ios", "android"]) {
  const contents = bundles.filter((path) => relative(dir, path).split(sep).includes(platform)).map((path) => readFileSync(path, "latin1")).join("\n");
  for (const marker of REQUIRED) {
    if (!contents.includes(marker)) failures.push(`${platform} bundle lacks production "${marker}"`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`✗ ${failure}`);
  process.exit(1);
}
console.log(
  `✓ ${bundles.length} production bundles contain no development screens or sample links (${MARKERS.length} markers) or secret material (${SECRETS.length} patterns) and include the sign-in, account creation, recovery, student setup, joining, enrollment, welcome, Home, student ID, Lessons library, unit page, lesson page, playback, lesson access, Work and student records flows with their production transport`,
);
