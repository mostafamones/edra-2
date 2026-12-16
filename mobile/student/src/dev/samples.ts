import { STUDENT_SCHEME } from "../appIdentity.ts";

/**
 * Synthetic links for exercising intake in development. The tokens match the invitation token shape but
 * belong to no academy; resolving them against a real service fails as an invalid invitation.
 */
export const SAMPLE_STUDENT_TOKEN = "devStudentInvite_0000000000000000000000000A";
export const SAMPLE_BOOKING_TOKEN = "devBookingLink_00000000000000000000000000B0";

export const SAMPLE_LINKS = [
  { id: "student", label: "Student invite", url: `${STUDENT_SCHEME}://invite/student/${SAMPLE_STUDENT_TOKEN}` },
  { id: "booking", label: "Booking join link", url: `${STUDENT_SCHEME}:///invite/booking/${SAMPLE_BOOKING_TOKEN}/join` },
  { id: "invalid", label: "Malformed invite", url: `${STUDENT_SCHEME}://invite/student/short-token` },
  { id: "foreign", label: "Unrelated link", url: `${STUDENT_SCHEME}://expo-development-client/?url=http%3A%2F%2Fexample` },
] as const;

/**
 * Sign-in preview outcomes, chosen by the password typed into the preview (any valid Egyptian number). The
 * preview never contacts the auth service.
 */
export const PREVIEW_SIGN_IN_PASSWORDS = {
  success: "preview-success",
  network: "preview-offline",
  rateLimited: "preview-limited",
  other: "preview-error",
  unconfirmed: "preview-unverified",
} as const;

/**
 * Account creation and recovery preview outcomes (development only, never contacting a service). Chosen by
 * the last four digits of any valid Egyptian number, the code or the password typed into the preview.
 */
export const PREVIEW_REGISTRATION = {
  /** Phone suffixes for signup. Any other number gets a WhatsApp challenge that verifies once opened. */
  signupPhones: {
    "0000": "code fallback (inbound signup disabled)",
    "1111": "wait before a new link",
    "2222": "too many attempts",
    "3333": "no connection",
    "4444": "message from another number locks the link",
    "5555": "first link expires",
    "6666": "number already registered",
    "7777": "account refused for this number",
    "8888": "account creation fails once",
    "9999": "status checks fail twice",
  },
  /** Phone suffixes for recovery. Any other number receives a code. */
  recoveryPhones: { "1111": "code not delivered", "2222": "too many attempts", "3333": "no connection" },
  validCode: "246810",
  expiredCode: "000000",
  passwords: {
    weak: "preview-weak",
    unknown: "preview-unknown",
    recoveryExpired: "preview-expire",
    othersRemain: "preview-others",
  },
  /** Never a real number: the preview never opens the link. */
  whatsappNumber: "200000000000",
} as const;

/**
 * Student setup preview (development only, never contacting a service). The starting state is chosen from
 * the setup preview list; outcomes follow the last four digits of the parent number or the code typed.
 */
export const PREVIEW_SETUP = {
  /** Starting states listed by the setup preview. */
  scenarios: {
    fresh: "New student: WhatsApp link or code",
    codeOnly: "Code only (links turned off)",
    interruptedLink: "Interrupted WhatsApp link",
    interruptedCode: "Interrupted parent code",
    level: "Parent verified: choose a level",
    levelRetry: "Level answer lost once",
    loadFails: "Setup status fails once",
    staff: "Staff account",
    done: "Setup already complete",
  },
  /** Parent number suffixes. Any other number verifies once its link is shared (or with the valid code). */
  parentPhones: {
    "1111": "wait before a new challenge",
    "2222": "too many challenges",
    "3333": "no connection",
    "4444": "message from another number locks the link",
    "5555": "the link expires",
    "6666": "the code isn't delivered",
    "7777": "the number can't receive WhatsApp",
    "9999": "status checks fail twice",
  },
  /** The preview account's own number: using it as the parent number is refused. */
  accountPhone: "+201009990000",
  validCode: "246810",
  endedCode: "000000",
  /** Never a real number: the preview never opens or sends the link. */
  whatsappNumber: "200000000001",
} as const;

export type PreviewSetupScenario = keyof typeof PREVIEW_SETUP.scenarios;

/**
 * Joining preview (development only, never contacting a service). Each scenario scripts the preview,
 * resolution and confirmation answers for the synthetic preview academy.
 */
export const PREVIEW_JOIN = {
  scenarios: {
    signedOut: "Signed out: invitation preview",
    signedOutInvalid: "Signed out: invalid invitation",
    options: "No academy: join options and skip",
    existing: "Existing record with student code",
    existingNoCode: "Existing record without a code",
    entryChanged: "Record changes before confirming",
    lostConfirm: "Confirmation answer lost once",
    alreadyConnected: "Resolves as already connected",
    enrollGroups: "New student: choose a group",
    enrollTracks: "New student: track, then group",
    enrollReturning: "Returning student: rejoin",
    enrollBooking: "Booking link: group required",
    enrollNoGroups: "No groups: join without one",
    enrollGroupFull: "Group fills while joining",
    enrollChanged: "Offer changes before joining (409)",
    enrollLost: "Join answer lost once",
    welcomeReduced: "Joined: reduced-motion welcome",
    landing: "Connected: one academy",
    landingMany: "Connected: two academies",
    landingNotStarted: "Registered before teaching starts",
    landingSuspended: "Suspended academy beside another",
    landingNoYear: "Academy without an open year",
    landingFails: "Academies fail to load once",
    landingRefreshFails: "Pull to refresh fails once",
    landingShell: "Shell seams: tabs, ID, bell and content links",
    landingNewTerm: "Home content: new term, next class leads",
    landingQuiet: "Home content: quiet day",
    landingPartial: "Home content: Today and Results fail",
    landingContentFails: "Home content fails to load once",
    landingContentSlow: "Home content: first answer arrives late",
    archived: "Archived record: staff help",
    conflict: "Conflicting records: staff help",
    mismatch: "Record mismatch: staff help",
    closed: "Joining closed",
    levelUnavailable: "Level not offered",
    form: "First-time booking: booking form",
    invalid: "Invalid invitation",
    resolveFails: "Resolution fails once",
  },
  academy: "Preview Academy of Physics",
  /** The second connected academy in the two-academy landing. */
  otherAcademy: "Preview Language Studio",
  origin: "https://learn.edra.invalid",
  /** The preferred name the shell-seams preview's summary returns. */
  preferredName: "Preview Learner",
  /** Labels for the shell-seams preview's placeholder sections and tabs (never in production). */
  seamLabel: "Seam preview",
} as const;

export type PreviewJoinScenario = keyof typeof PREVIEW_JOIN.scenarios;

/** Development-only student ID previews (docs/id.md#development-preview). Never in production bundles. */
export const PREVIEW_ID = {
  scenarios: {
    idMany: "Two academies: code, and suspended without code",
    idSingle: "One academy with a code",
    idArabic: "Arabic record name, long code",
    idNotStarted: "Registered before teaching starts",
    idEmpty: "Empty: no current-year record",
    idFails: "IDs fail to load once",
    idBlocked: "Staff account",
    idAccountEnds: "Account ends while open",
  },
  /** Synthetic codes: scanner-compatible, never issued by an academy. */
  codes: { first: "PRVID-104", long: "PRVID-ABCDEFGH-12345" },
  recordName: "Preview ID Record",
  arabicName: "طالب المعاينة",
} as const;

export type PreviewIdScenario = keyof typeof PREVIEW_ID.scenarios;

/** Development-only Lessons library previews (docs/lessons.md#development-preview). Never in production bundles. */
export const PREVIEW_LESSONS = {
  scenarios: {
    lessonsMany: "Two academies: units, lessons and Show all",
    lessonsOne: "One academy",
    lessonsPartial: "One academy fails, then retries",
    lessonsSuspended: "Suspended academy beside another",
    lessonsEmpty: "Nothing held yet: Show all",
    lessonsFails: "Library fails to load once",
    lessonsRefreshFails: "Pull to refresh fails once",
    lessonsBlocked: "Staff account",
    lessonsActions: "Lesson action seams (later milestones)",
    lessonsPageErrors: "Unit and lesson page failures",
  },
  /** Synthetic curriculum titles; no academy publishes them. */
  titles: {
    motion: "Preview: uniform circular motion",
    waves: "Preview: sound waves",
    optics: "Preview: light and optics",
    gravity: "Preview: measuring g",
    safety: "Preview: lab safety",
    rotation: "Preview: rotational dynamics",
    revision: "Preview: kinematics revision",
    essays: "Preview: essay planning",
    writing: "Preview: creative writing",
    reading: "Preview: reading comprehension",
    grammar: "Preview: grammar drills",
    vectors: "Preview: vectors",
    notes: "Preview: note-taking",
    angular: "Preview: angular motion",
    centripetal: "Preview: centripetal motion",
    applications: "Preview: applications",
    orbits: "Preview: orbits",
    tangential: "Preview: tangential velocity",
    radians: "Preview: radians and degrees",
    period: "Preview: period and frequency",
    acceleration: "Preview: centripetal acceleration",
    force: "Preview: centripetal force",
    satellites: "Preview: satellites",
    banking: "Preview: banked curves",
    loops: "Preview: vertical loops",
    spacing: "Preview: wave basics",
    pitch: "Preview: pitch and loudness",
    direction: "Preview: direction of velocity",
    toward: "Preview: acceleration toward the centre",
    worked: "Preview: worked example",
    sheet: "Preview: formula sheet",
    calculating: "Preview: calculating acceleration",
    calculatingAnswers: "Preview: calculating acceleration answers",
    prerequisiteExam: "Preview: unit 1 test",
    coupon: "Preview unit pass",
  },
} as const;

export type PreviewLessonsScenario = keyof typeof PREVIEW_LESSONS.scenarios;

/** Development-only player previews (docs/player.md#development-preview). Never in production bundles. */
export const PREVIEW_PLAYER = {
  scenarios: {
    playerStream: "Stream: resume at 1:30, tracked",
    playerYouTube: "YouTube: tracked",
    playerYouTubeUntracked: "YouTube without a duration: untracked",
    playerPlaceholder: "Video not ready yet",
    playerRenewal: "Short credentials: renew every minute",
    playerAccessEnds: "Access ends at the first renewal",
    playerOrder: "Earlier lesson required",
    playerSuspended: "Academy suspended",
    playerProvider: "Video provider fails once",
    playerFlaky: "Checkpoints lose every other response",
    playerSessionLost: "Progress session lost once",
    playerAutoAdvance: "Near the end: auto-advance to the next video",
    playerAccountEnds: "Account ends after 10 seconds",
  },
  /** Synthetic lesson and item titles; no academy publishes them. */
  titles: {
    lesson: "Preview: centripetal acceleration",
    first: "Preview: direction of velocity",
    second: "Preview: acceleration toward the centre",
    third: "Preview: worked example",
  },
  /** Public sample media (Blender Foundation, CC BY 3.0) used only by the development preview. */
  media: {
    stream: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
    poster: "https://upload.wikimedia.org/wikipedia/commons/c/c5/Big_buck_bunny_poster_big.jpg",
    youtube: "aqz-KE-bpKQ",
  },
} as const;

export type PreviewPlayerScenario = keyof typeof PREVIEW_PLAYER.scenarios;
/** Lesson access actions over an in-memory preview lesson (never in production). */
export const PREVIEW_ACCESS = {
  scenarios: {
    accessExtension: "Expired: confirm the 48-hour extension",
    accessExtensionLost: "Extension response lost, then replayed",
    accessExtensionUsed: "Expired: extension already used",
    accessExtensionPrerequisites: "Expired: requirements unmet",
    accessCoupon: "Locked: redeem a coupon",
    accessCouponLost: "Coupon response lost, then replayed",
    accessCouponThrottled: "Coupon attempts throttled",
    accessPrerequisites: "Locked: requirements unmet",
    accessLocked: "Locked without a coupon type",
    accessRevoked: "Revoked lesson access preview",
  },
  academy: "Preview Newton Academy",
  lesson: "Preview: centripetal acceleration",
  required: "Preview: circular motion basics",
  requiredWork: "Preview worksheet 4",
  couponType: "Preview Regular",
  /** The only code the preview accepts; every other well-formed code is unavailable. */
  code: "PRV-AB7K-9M3R",
} as const;

export type PreviewAccessScenario = keyof typeof PREVIEW_ACCESS.scenarios;
/** Synthetic Home content for the joining preview's student Home (never in production). */
export const PREVIEW_HOME = {
  unit: "Preview unit: Circular motion",
  lesson: "Preview lesson: Centripetal force",
  otherUnit: "Preview unit: Essay structure",
  otherLesson: "Preview lesson: Topic sentences",
  looseLesson: "Preview lesson: Revision notes",
  classTitle: "Preview physics class",
  room: "Preview Room 3",
  exam: "Preview unit 3 exam",
  otherExam: "Preview reading exam",
  assignment: "Preview worksheet 5",
  result: "Preview unit 2 exam",
} as const;
