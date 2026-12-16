import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";

import { CaptureError, checkSize, detectMime, fileName, makePdf } from "./capture.ts";

test("written files must be nonempty and at most 8 MB", () => {
  checkSize(8 * 1024 * 1024);
  for (const size of [0, -1, NaN, 8 * 1024 * 1024 + 1]) assert.throws(() => checkSize(size), CaptureError);
});

test("file signatures identify allowed formats without trusting picker metadata", () => {
  const mime = (header: string) => detectMime(Buffer.from(header, "latin1"));
  assert.equal(mime("%PDF-1.7"), "application/pdf");
  assert.equal(mime("\xff\xd8\xff"), "image/jpeg");
  assert.equal(mime("\x89PNG\r\n\x1a\n"), "image/png");
  assert.equal(mime("RIFF1234WEBP"), "image/webp");
  assert.equal(mime("\0\0\0\x14ftypmif10000heic"), "image/heic");
  for (const header of ["fake.pdf", "GIF89a", "\0\0\0\x14ftypavif0000mif1", "RIFF1234WAVE"]) {
    assert.throws(() => mime(header), CaptureError);
  }
});

test("scan PDF preserves order and aspect ratio with one page per JPEG", async () => {
  const frame = (width: number, height: number) => Uint8Array.of(
    255, 216, 255, 192, 0, 11, 8, 0, height, 0, width, 1, 1, 17, 0, 255, 217,
  );
  const bytes = await makePdf(["portrait", "landscape"], async uri =>
    uri === "portrait" ? frame(50, 100) : frame(100, 50));
  assert.equal(detectMime(bytes), "application/pdf");
  const pdf = await PDFDocument.load(bytes);
  assert.deepEqual(pdf.getPages().map(page => page.getSize()), [
    { width: 396, height: 792 }, { width: 792, height: 396 },
  ]);
});

test("file names fall back by type and clamp to the server limit with their extension", () => {
  assert.equal(fileName(null, "application/pdf"), "Written work.pdf");
  assert.equal(fileName("   ", "image/jpeg"), "Photo.jpg");
  assert.equal(fileName("..", "image/png"), "Photo.png");
  assert.equal(fileName("/var/mobile/tmp/My\nscan.pdf", "application/pdf"), "My scan.pdf");
  const long = fileName(`${"a".repeat(400)}.jpeg`, "image/jpeg");
  assert.equal(long.length, 250);
  assert.ok(long.endsWith(".jpeg"));
  assert.equal(fileName("x".repeat(260), "image/png").length, 250);
});
