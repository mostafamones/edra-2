import assert from "node:assert/strict";
import { test } from "node:test";

import jsQR from "jsqr";

import { darkRuns, qrMatrix, QUIET_ZONE, type QrMatrix } from "./qr.ts";

/** Rasterises the rendered runs (not the matrix) with the quiet zone, as the screen draws them. */
function rasterise(matrix: QrMatrix, scale: number) {
  const side = (matrix.size + QUIET_ZONE * 2) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const run of darkRuns(matrix)) {
    for (let y = (run.row + QUIET_ZONE) * scale; y < (run.row + QUIET_ZONE + 1) * scale; y += 1) {
      for (let x = (run.column + QUIET_ZONE) * scale; x < (run.column + QUIET_ZONE + run.length) * scale; x += 1) {
        const offset = (y * side + x) * 4;
        pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 0;
      }
    }
  }
  return { pixels, side };
}

/** Mirrors `normalizeCode` in mobile/react-native/src/features/sessions/scanner.ts (the instructor scanner). */
const scannerCode = (text: string) => {
  const code = text.trim().toUpperCase();
  return /^[A-Z0-9-]{1,20}$/.test(code) ? code : null;
};

test("an independent decoder reads back exactly the student code from the rendered QR", () => {
  for (const code of ["S-104", "NWT-04281", "0", "A", "ABCDEFGHIJ-123456789", "PRV-0042", "--"]) {
    const matrix = qrMatrix(code);
    for (const scale of [3, 8]) {
      const { pixels, side } = rasterise(matrix, scale);
      const decoded = jsQR(pixels, side, side, { inversionAttempts: "dontInvert" });
      assert.ok(decoded, `${code} decodes at scale ${scale}`);
      assert.equal(decoded.data, code, "bare text: no URL, prefix or other data");
      assert.equal(scannerCode(decoded.data), code, "the scanner accepts the decoded text unchanged");
    }
  }
});

test("codes stay in small symbols and runs cover every dark module once", () => {
  for (const code of ["S-104", "ABCDEFGHIJ-123456789"]) {
    const matrix = qrMatrix(code);
    assert.ok(matrix.size <= 25, `${code}: version 2 or smaller (${matrix.size})`);
    const covered = darkRuns(matrix).reduce((sum, run) => sum + run.length, 0);
    const dark = matrix.dark.flat().filter(Boolean).length;
    assert.equal(covered, dark);
  }
});

test("only scanner-compatible codes are encoded", () => {
  for (const payload of ["", "s-104", "https://edra.example/S-104", "A".repeat(21), "S 104", "منى"]) {
    assert.throws(() => qrMatrix(payload), TypeError, JSON.stringify(payload));
  }
});
