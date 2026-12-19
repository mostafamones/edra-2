// Regenerates ios/ and android/ twice from app.config.ts, checks the Edra Student identity and
// platform settings in the generated projects, and fails if the two generations differ.
//   node scripts/verify-prebuild.mjs
// Runs on Linux or macOS without CocoaPods or Gradle (prebuild uses --no-install).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_ID = "com.mostafamones.edra.student";
const SCHEME = "edra-student";
const INSTRUCTOR_IDS = ["com.mostafamones.edra.rn", "edra-rn"];
const failures = [];

function prebuild() {
  execFileSync("npx", ["expo", "prebuild", "--clean", "--no-install", "--platform", "all"], {
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, CI: "1", EXPO_NO_GIT_STATUS: "1" },
  });
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// expo-dev-client adds an Xcode build phase with a random object ID on each run; number IDs by first use.
function canonical(path) {
  const content = readFileSync(path);
  if (!path.endsWith(".pbxproj")) return content;
  const ids = new Map();
  return content.toString("utf8").replace(/\b[0-9A-F]{24}\b/g, (id) => {
    if (!ids.has(id)) ids.set(id, `OBJECT${ids.size}`);
    return ids.get(id);
  });
}

function treeHash() {
  const hash = createHash("sha256");
  for (const path of [...files("ios"), ...files("android")].sort()) {
    hash.update(relative(".", path)).update("\0").update(canonical(path)).update("\0");
  }
  return hash.digest("hex");
}

function expect(label, ok) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failures.push(label);
}

prebuild();
const first = treeHash();
prebuild();
const second = treeHash();
expect(`prebuild is reproducible (${first.slice(0, 12)})`, first === second);

const iosProject = readdirSync("ios").find((name) => name.endsWith(".xcodeproj")).replace(".xcodeproj", "");
const pbxproj = readFileSync(join("ios", `${iosProject}.xcodeproj`, "project.pbxproj"), "utf8");
const infoPlist = readFileSync(join("ios", iosProject, "Info.plist"), "utf8");
const podfileProps = JSON.parse(readFileSync(join("ios", "Podfile.properties.json"), "utf8"));
const bundleIds = new Set([...pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([^";]+)"?;/g)].map((m) => m[1]));

expect(`iOS bundle identifier is ${APP_ID}`, bundleIds.size === 1 && bundleIds.has(APP_ID));
expect("iOS display name is Edra Student", infoPlist.includes("<string>Edra Student</string>"));
expect(`iOS URL scheme includes ${SCHEME}`, infoPlist.includes(`<string>${SCHEME}</string>`));
expect("iOS deployment target is 17.0", podfileProps["ios.deploymentTarget"] === "17.0");
expect("iOS project has no signing team", !pbxproj.includes("DEVELOPMENT_TEAM"));
expect("iOS has no arbitrary loads", !/NSAllowsArbitraryLoads<\/key>\s*<true\/>/.test(infoPlist));
expect("iOS requests no Face ID usage", !infoPlist.includes("NSFaceIDUsageDescription"));
expect(
  "iOS explains camera use for invitations and written work",
  /<key>NSCameraUsageDescription<\/key>\s*<string>[^<]*invitation QR codes[^<]*written work[^<]*<\/string>/.test(infoPlist),
);
expect(
  "iOS explains photo selection for written work",
  /<key>NSPhotoLibraryUsageDescription<\/key>\s*<string>[^<]*written work[^<]*<\/string>/.test(infoPlist),
);
expect("iOS requests no microphone usage", !infoPlist.includes("NSMicrophoneUsageDescription"));

const gradle = readFileSync(join("android", "app", "build.gradle"), "utf8");
const manifest = readFileSync(join("android", "app", "src", "main", "AndroidManifest.xml"), "utf8");
const strings = readFileSync(join("android", "app", "src", "main", "res", "values", "strings.xml"), "utf8");

expect(`Android applicationId is ${APP_ID}`, gradle.includes(`applicationId '${APP_ID}'`));
expect(`Android namespace is ${APP_ID}`, gradle.includes(`namespace '${APP_ID}'`));
expect("Android app name is Edra Student", strings.includes(">Edra Student</string>"));
expect(`Android intent filter handles ${SCHEME}`, manifest.includes(`android:scheme="${SCHEME}"`));
expect("Android main manifest disallows cleartext", manifest.includes('android:usesCleartextTraffic="false"'));
expect(
  "Android Auto Backup excludes secure storage",
  manifest.includes('android:fullBackupContent="@xml/secure_store_backup_rules"') &&
    manifest.includes('android:dataExtractionRules="@xml/secure_store_data_extraction_rules"'),
);
// The rules ship as expo-secure-store library resources and are merged into the app at build time.
const xml = join("node_modules", "expo-secure-store", "android", "src", "main", "res", "xml");
for (const rules of ["secure_store_backup_rules.xml", "secure_store_data_extraction_rules.xml"]) {
  let content = "";
  try {
    content = readFileSync(join(xml, rules), "utf8");
  } catch {}
  expect(`Android ${rules} excludes SecureStore preferences`, /<exclude[^>]+path="SecureStore"/.test(content));
}
expect("Android requests the camera for invitations and written work", manifest.includes('android.permission.CAMERA"'));
expect(
  "Android declares POST_NOTIFICATIONS for Android 13+ settings prompt",
  manifest.includes('android.permission.POST_NOTIFICATIONS"'),
);
for (const permission of ["RECORD_AUDIO", "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE", "SYSTEM_ALERT_WINDOW"]) {
  expect(
    `Android removes ${permission}`,
    new RegExp(`android\\.permission\\.${permission}"\\s+tools:node="remove"`).test(manifest),
  );
}

// Lesson videos (expo-video) play only in the visible player.
expect("iOS declares no background audio mode", !/<key>UIBackgroundModes<\/key>[\s\S]*?<string>audio<\/string>/.test(infoPlist));
expect("Android declares no Picture in Picture activity", !manifest.includes('android:supportsPictureInPicture="true"'));
expect("Android declares no media playback service", !manifest.includes("FOREGROUND_SERVICE_MEDIA_PLAYBACK"));

// Push notifications (expo-notifications): iOS aps-environment entitlement and Android default channel.
const entitlements = files("ios").find((p) => p.endsWith(".entitlements"));
const entitlementsContent = entitlements ? readFileSync(entitlements, "utf8") : "";
expect("iOS entitlements include aps-environment", entitlementsContent.includes("<key>aps-environment</key>"));
expect("iOS declares no background remote-notification mode", !/<key>UIBackgroundModes<\/key>[\s\S]*?<string>remote-notification<\/string>/.test(infoPlist));
expect(
  "Android declares expo-notifications default channel",
  manifest.includes('android:value="edra-student-default"'),
);

// Brand icons (assets/brand): iOS uses the Icon Composer file; Android an adaptive icon with a themed layer.
expect("iOS app icon is the Edra Icon Composer file", /ASSETCATALOG_COMPILER_APPICON_NAME = "?edra"?;/.test(pbxproj));
const res = join("android", "app", "src", "main", "res");
const readOptional = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};
const adaptive = readOptional(join(res, "mipmap-anydpi-v26", "ic_launcher.xml"));
expect(
  "Android adaptive icon has background, foreground and monochrome layers",
  ["@color/iconBackground", "@mipmap/ic_launcher_foreground", "@mipmap/ic_launcher_monochrome"].every((layer) => adaptive.includes(layer)),
);
const colors = readOptional(join(res, "values", "colors.xml"));
expect("Android adaptive icon background is the brand green", colors.includes('<color name="iconBackground">#258960</color>'));
const resFiles = files(res).map((path) => relative(res, path));
for (const name of ["ic_launcher", "ic_launcher_round", "ic_launcher_foreground", "ic_launcher_monochrome"]) {
  expect(`Android generates ${name} at every density`, ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"].every((d) => resFiles.includes(join(`mipmap-${d}`, `${name}.webp`))));
}
expect(
  "Android notification icon is the brand mark (status bar and FCM default)",
  resFiles.includes(join("drawable-xxxhdpi", "notification_icon.png")) &&
    manifest.includes('android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/notification_icon"'),
);

// Release signing (plugins/with-android-release-signing.cjs): upload key from Gradle properties, else debug.
expect(
  "Android release build type signs with the upload key when configured",
  gradle.includes("signingConfig findProperty('EDRA_STUDENT_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug"),
);
expect("Android release signing reads no credentials from the repository", !/storePassword '(?!android')/.test(gradle));
// Deployment-only Firebase config is applied only when EDRA_STUDENT_GOOGLE_SERVICES_FILE is supplied.
if (!process.env.EDRA_STUDENT_GOOGLE_SERVICES_FILE) {
  expect("Android has no Firebase config without EDRA_STUDENT_GOOGLE_SERVICES_FILE", !files("android").some((p) => p.endsWith("google-services.json")));
}

const generated = [...files("ios"), ...files("android")].filter((p) => /\.(pbxproj|plist|gradle|xml|json|properties)$/.test(p));
const leaks = generated.filter((p) => INSTRUCTOR_IDS.some((id) => readFileSync(p, "utf8").includes(id)));
expect("no instructor identifiers in generated projects", leaks.length === 0);

if (failures.length) {
  console.error(`\n${failures.length} prebuild check(s) failed.`);
  process.exit(1);
}
console.log("\nPrebuild configuration verified.");
