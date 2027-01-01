export const maxBytes = 8 * 1024 * 1024;

export class CaptureError extends Error {}

export function checkSize(size: number) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new CaptureError("Choose a readable, nonempty file.");
  if (size > maxBytes) throw new CaptureError("Choose a file up to 8 MB or scan fewer pages.");
}

export function detectMime(header: Uint8Array) {
  const signature = String.fromCharCode(...header.subarray(0, 256));
  if (signature.startsWith("%PDF-")) return "application/pdf";
  if (signature.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (signature.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (signature.startsWith("RIFF") && signature.startsWith("WEBP", 8)) return "image/webp";
  if (signature.startsWith("ftyp", 4)) {
    const end = Math.min(signature.length, new DataView(header.buffer, header.byteOffset).getUint32(0));
    for (let offset = 8; offset + 4 <= end; offset += 4) {
      if (offset !== 12 && /^(heic|heix|hevc|hevx|heim|heis)$/.test(signature.slice(offset, offset + 4))) {
        return "image/heic";
      }
    }
  }
  throw new CaptureError("Choose a PDF, JPEG, PNG, WebP, HEIC or HEIF file.");
}

export async function makePdf(pages: string[], read: (uri: string) => Promise<Uint8Array>) {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  let total = 0;
  for (const uri of pages) {
    const bytes = await read(uri);
    total += bytes.length;
    checkSize(total);
    const image = await pdf.embedJpg(bytes);
    const { width, height } = image.scaleToFit(792, 792);
    pdf.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  const result = await pdf.save();
  checkSize(result.length);
  return result;
}

const maxName = 250;
const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

/** A server-acceptable display name: trimmed, single-line, at most 250 characters, keeping its extension. */
export function fileName(name: string | null | undefined, mime: string) {
  const base = (name ?? "")
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f\u00a0\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const fallback = `${mime === "application/pdf" ? "Written work" : "Photo"}.${extensions[mime] ?? "bin"}`;
  if (!base || /^\.+$/.test(base)) return fallback;
  if (base.length <= maxName) return base;
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && base.length - dot <= 10 ? base.slice(dot) : "";
  let stem = base.slice(0, maxName - ext.length);
  // Do not leave half of a surrogate pair at the cut.
  if (/[\ud800-\udbff]$/.test(stem)) stem = stem.slice(0, -1);
  return `${stem.trimEnd()}${ext}`;
}
