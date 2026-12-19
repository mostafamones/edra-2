// Signs Android release builds with the Edra Student upload key when its Gradle properties are present,
// and otherwise keeps the template's debug keystore (local release testing only).
//
// The key and passwords never enter the repository or app config. Supply them at build time as Gradle
// properties, for example in ~/.gradle/gradle.properties or as ORG_GRADLE_PROJECT_<NAME> environment
// variables:
//   EDRA_STUDENT_UPLOAD_STORE_FILE      absolute path to the upload keystore
//   EDRA_STUDENT_UPLOAD_STORE_PASSWORD
//   EDRA_STUDENT_UPLOAD_KEY_ALIAS
//   EDRA_STUDENT_UPLOAD_KEY_PASSWORD
// Setting the store file without the other three fails the Gradle configuration.
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "EDRA_STUDENT_UPLOAD_STORE_FILE";

const RELEASE_SIGNING = `signingConfigs {
        release {
            // Edra Student upload key (plugins/with-android-release-signing.cjs); unset means debug signing.
            def uploadStoreFile = findProperty('${MARKER}')
            if (uploadStoreFile) {
                def missing = ['EDRA_STUDENT_UPLOAD_STORE_PASSWORD', 'EDRA_STUDENT_UPLOAD_KEY_ALIAS', 'EDRA_STUDENT_UPLOAD_KEY_PASSWORD']
                    .findAll { !findProperty(it) }
                if (missing) {
                    throw new GradleException("Edra Student release signing is missing: \${missing.join(', ')}")
                }
                storeFile file(uploadStoreFile)
                storePassword findProperty('EDRA_STUDENT_UPLOAD_STORE_PASSWORD')
                keyAlias findProperty('EDRA_STUDENT_UPLOAD_KEY_ALIAS')
                keyPassword findProperty('EDRA_STUDENT_UPLOAD_KEY_PASSWORD')
            }
        }`;

function applyReleaseSigning(gradle) {
  if (gradle.includes(MARKER)) return gradle;
  if (!/signingConfigs \{/.test(gradle)) throw new Error("with-android-release-signing: no signingConfigs block in app/build.gradle");
  let next = gradle.replace(/signingConfigs \{/, RELEASE_SIGNING);

  // Only the release build type switches; debug keeps the debug keystore.
  const releaseType = /(buildTypes \{[\s\S]*?\brelease \{[\s\S]*?)signingConfig signingConfigs\.debug/;
  if (!releaseType.test(next)) throw new Error("with-android-release-signing: release build type has no debug signingConfig to replace");
  next = next.replace(
    releaseType,
    `$1signingConfig findProperty('${MARKER}') ? signingConfigs.release : signingConfigs.debug`,
  );
  return next;
}

module.exports = function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("with-android-release-signing: expected a Groovy app/build.gradle");
    }
    config.modResults.contents = applyReleaseSigning(config.modResults.contents);
    return config;
  });
};

module.exports.applyReleaseSigning = applyReleaseSigning;
