import type { PlaybackRefusal } from "../../api/studentPlayback.ts";
import { ACADEMY_MESSAGES, accessStatus } from "../academy/messages.ts";
import type { PlayerFailure } from "./playerModel.ts";

/** Copy for the lesson player. Labels and status feedback only, no helper text. */
export const PLAYER_MESSAGES = {
  loading: "Loading video",
  play: "Play",
  pause: "Pause",
  replay: "Replay",
  back10: "Back 10 seconds",
  forward10: "Forward 10 seconds",
  speed: "Playback speed",
  fullscreen: "Full screen",
  seek: "Seek",
  autoAdvance: "Auto-advance",
  previous: "Previous",
  next: "Next",
  nextLesson: "Next lesson",
  upNext: "Up next",
  cancel: "Cancel",
  playNow: "Play now",
  retry: "Try again",
  placeholder: "This video isn't ready yet.",
  document: "This item opens as a document.",
  openDocument: "Open document",
  untracked: "Not counted toward progress",
  watched: "Watched",
  failed: {
    provider: "The video service isn't responding.",
    unavailable: "Couldn't load this video.",
    rate_limited: ACADEMY_MESSAGES.rateLimited,
    network: ACADEMY_MESSAGES.network,
    playback: "Playback stopped.",
  } satisfies Record<PlayerFailure, string>,
} as const;

/** Title and optional message for a refusal. Status only, never staff reasons. */
export function refusalMessage(refusal: PlaybackRefusal, academyName: string | null): { title: string; message?: string } {
  switch (refusal.kind) {
    case "access_required":
      return { title: "Your access to this lesson has ended." };
    case "order_required":
      return { title: "Watch the earlier lesson first." };
    case "material_unavailable":
      return { title: "This video isn't available right now." };
    case "not_found":
      return { title: "This lesson is no longer available." };
    case "student_required":
      return { title: ACADEMY_MESSAGES.studentRequired };
    case "unauthenticated":
      return { title: "Sign in again to continue." };
    case "learning_unavailable": {
      const reason = refusal.reason;
      if (reason === "suspended" || reason === "not_started" || reason === "no_current_year") {
        const status = accessStatus(reason, academyName ?? "your academy");
        if (status) return { title: status.title, message: status.message };
      }
      return { title: "Lessons aren't available right now." };
    }
  }
}

/** `4:18`, `1:02:05`. Negative or unknown values read `0:00`. */
export function formatTime(seconds: number | null): string {
  const total = seconds !== null && Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/** Spoken position for the seek control, e.g. "4 minutes 18 seconds of 12 minutes 44 seconds". */
export function spokenTime(seconds: number | null): string {
  const total = seconds !== null && Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const parts: string[] = [];
  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  if (minutes) parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  if (rest || !parts.length) parts.push(`${rest} ${rest === 1 ? "second" : "seconds"}`);
  return parts.join(" ");
}
