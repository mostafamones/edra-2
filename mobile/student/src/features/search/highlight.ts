export type HighlightSegment = Readonly<{
  text: string;
  match: boolean;
}>;

/**
 * Splits `text` into plain and matched segments for case-insensitive substring highlighting.
 * Always returns at least one segment when `text` is non-empty.
 */
export function highlightSegments(text: string, query: string): readonly HighlightSegment[] {
  const needle = query.trim();
  if (!text || !needle) return text ? [{ text, match: false }] : [];

  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const segments: HighlightSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerNeedle, cursor);
    if (idx === -1) {
      segments.push({ text: text.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      segments.push({ text: text.slice(cursor, idx), match: false });
    }
    const end = idx + needle.length;
    segments.push({ text: text.slice(idx, end), match: true });
    cursor = end;
  }

  return segments;
}
