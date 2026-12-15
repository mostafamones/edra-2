import type { ConcernAttachment } from "./contracts";
import type { ConcernMediaSummary } from "./validation";

/** Same-origin media route: each request rechecks access, so the URL itself grants nothing. */
export function concernMediaUrl(academyId: string, concernId: string, attachmentId: string, download = false) {
  return `/api/concerns/${academyId}/${concernId}/${attachmentId}${download ? "?download=1" : ""}`;
}

export function concernMediaSummary(attachments: ConcernAttachment[], records: unknown[] = []): ConcernMediaSummary {
  const voice = attachments.find((item) => item.kind === "voice");
  if (!attachments.length && !records.length) return null;
  return { count: attachments.length, voice: !!voice, seconds: voice?.durationSeconds ?? null, ...(records.length ? { records: records.length } : {}) };
}

/** Preview text for a live message with no text: its media, else its records; never a deletion placeholder. */
export function concernMediaLabel(media: Pick<NonNullable<ConcernMediaSummary>, "count" | "voice" | "records"> & { seconds?: number | null } | null) {
  if (!media) return "";
  if (media.count === 0) return media.records === 1 ? "Record" : media.records ? `${media.records} records` : "";
  const voice = media.seconds ? `Voice note ${formatDuration(media.seconds)}` : "Voice note";
  if (media.count === 1) return media.voice ? voice : "Attachment";
  return media.voice ? `${voice} and ${media.count - 1} more` : `${media.count} attachments`;
}

/** What attachments are called in a quote: "Image", "2 documents", "Voice note", or "3 attachments" when mixed. */
export function concernAttachmentsLabel(attachments: ConcernAttachment[]) {
  const kinds = attachments.map((item) => item.kind === "voice" ? "voice" as const : item.contentType.startsWith("image/") ? "image" as const : "document" as const);
  const kind = kinds.every((item) => item === kinds[0]) ? kinds[0] : "mixed" as const;
  const names = { voice: ["Voice note", "voice notes"], image: ["Image", "images"], document: ["Document", "documents"], mixed: ["Attachment", "attachments"] }[kind];
  const seconds = kind === "voice" && kinds.length === 1 ? attachments[0].durationSeconds : null;
  return { kind, label: kinds.length === 1 ? (seconds ? `${names[0]} ${formatDuration(seconds)}` : names[0]) : `${kinds.length} ${names[1]}` };
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
