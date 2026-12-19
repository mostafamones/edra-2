import type { LessonAccessService } from "../../api/lessonAccess.ts";
import type { PlaybackService } from "../../api/studentPlayback.ts";
import type { AssessmentKind } from "../../api/studentLessons.ts";

/**
 * Typed seams from the lesson page to later milestones: the player, documents, assessments (Work), coupon
 * redemption and the annual access extension. Production binds the playback and access services. While a callback is unbound its
 * control is hidden, so the lesson page never shows a dead or fake action.
 *
 * Requests carry identifiers and titles for the destination's header only, never tokens, playback ids or
 * document links: each destination authorizes again with the server before it shows anything. Every request
 * names its owning academy.
 */

/** The lesson a request comes from. */
export type LessonActionContext = Readonly<{
  academyId: string;
  academyName: string;
  lessonId: string;
  lessonTitle: string;
  /**
   * Re-reads the lesson page in place (for example after progress, a redeemed coupon or an activated
   * extension). Does nothing once the page has closed or the account has ended.
   */
  reload: () => void;
}>;

/** Play an explanation video. `positionSeconds` is the saved resume position, if any. */
export type PlayRequest = LessonActionContext &
  Readonly<{ itemId: string; itemTitle: string; positionSeconds: number | null }>;

/** Open a document attached to the lesson. */
export type DocumentRequest = LessonActionContext & Readonly<{ itemId: string; itemTitle: string }>;

/**
 * Open related work: an assignment or exam (`answers: false`) or its answer material (`answers: true`). Also
 * used for a prerequisite assessment of an earlier lesson, in which case the lesson fields name that lesson.
 */
export type AssessmentRequest = LessonActionContext &
  Readonly<{ assessmentId: string; assessmentKind: AssessmentKind; title: string; answers: boolean }>;

/** Redeem a coupon of `couponType` for this lesson. Call `reload` once the server acknowledges it. */
export type CouponRequest = LessonActionContext & Readonly<{ couponType: string }>;

/**
 * Confirm the academy's single 48-hour extension for this expired lesson. The flow must show the resulting
 * end time before commitment and call `reload` once the server acknowledges it.
 */
export type ExtensionRequest = LessonActionContext & Readonly<{ expiredAt: string | null }>;

export type LessonActions = Readonly<{
  lessonAccess?: LessonAccessService | null;
  playback?: Readonly<{ service: PlaybackService; youtubeOrigin: string }> | null;
  play?: ((request: PlayRequest) => void) | null;
  openDocument?: ((request: DocumentRequest) => void) | null;
  openAssessment?: ((request: AssessmentRequest) => void) | null;
  redeemCoupon?: ((request: CouponRequest) => void) | null;
  extendAccess?: ((request: ExtensionRequest) => void) | null;
}>;
