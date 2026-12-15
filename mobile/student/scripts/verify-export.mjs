// Fails if a production export contains development-only code: developer screens or the synthetic
// sample invitation tokens. Development screens load through a `__DEV__`-guarded `require`, which Metro
// folds away in production.
//   node scripts/verify-export.mjs <export-dir>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { PREVIEW_REGISTRATION, PREVIEW_SETUP, PREVIEW_SIGN_IN_PASSWORDS, SAMPLE_BOOKING_TOKEN, SAMPLE_STUDENT_TOKEN } from "../src/dev/samples.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: node scripts/verify-export.mjs <export-dir>");
  process.exit(1);
}

// Strings that exist only in development modules (sample tokens and developer menu rows).
const MARKERS = [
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
];

function files(path) {
  return statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => files(join(path, name))) : [path];
}

const bundles = files(dir).filter((path) => /\.(js|hbc)$/.test(path));
const failures = [];
for (const platform of ["ios", "android"]) {
  if (!bundles.some((path) => path.includes(`/${platform}/`))) failures.push(`no ${platform} bundle in ${dir}`);
}
for (const path of bundles) {
  const contents = readFileSync(path, "latin1");
  for (const marker of MARKERS) {
    if (contents.includes(marker)) failures.push(`${relative(dir, path)} contains development-only "${marker}"`);
  }
}

for (const platform of ["ios", "android"]) {
  const contents = bundles.filter((path) => path.includes(`/${platform}/`)).map((path) => readFileSync(path, "latin1")).join("\n");
  for (const marker of REQUIRED) {
    if (!contents.includes(marker)) failures.push(`${platform} bundle lacks production "${marker}"`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`✗ ${failure}`);
  process.exit(1);
}
console.log(
  `✓ ${bundles.length} production bundles contain no development screens or sample links (${MARKERS.length} markers) and include the sign-in, account creation, recovery and student setup flows with their production transport`,
);
