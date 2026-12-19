import qrcode from "qrcode-generator";

import { STUDENT_CODE } from "../../api/studentIds.ts";

/**
 * A standard QR code of the bare student code, as the instructor scanner reads it (the text, trimmed and
 * uppercased, matching `^[A-Z0-9-]{1,20}$`). Codes always fit QR alphanumeric mode, so the symbol stays
 * small (version 1 or 2) and dense modules stay large on screen. Error correction M tolerates glare and
 * screen scratches. Pure and synchronous: nothing is cached, stored or sent.
 */
export type QrMatrix = Readonly<{
  /** Modules per side, without the quiet zone. */
  size: number;
  /** `dark[row][column]`. */
  dark: readonly (readonly boolean[])[];
}>;

/** The light margin a scanner needs around the symbol, in modules (ISO/IEC 18004). */
export const QUIET_ZONE = 4;

export function qrMatrix(payload: string): QrMatrix {
  if (!STUDENT_CODE.test(payload)) throw new TypeError("not a student code");
  const code = qrcode(0, "M");
  code.addData(payload, "Alphanumeric");
  code.make();
  const size = code.getModuleCount();
  const dark = Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => code.isDark(row, column)));
  return { size, dark };
}

/** One horizontal run of dark modules, so a row renders as a few rectangles instead of one view per module. */
export type QrRun = Readonly<{ row: number; column: number; length: number }>;

export function darkRuns(matrix: QrMatrix): readonly QrRun[] {
  const runs: QrRun[] = [];
  matrix.dark.forEach((cells, row) => {
    let start = -1;
    for (let column = 0; column <= cells.length; column += 1) {
      const isDark = column < cells.length && cells[column];
      if (isDark && start < 0) start = column;
      else if (!isDark && start >= 0) {
        runs.push({ row, column: start, length: column - start });
        start = -1;
      }
    }
  });
  return runs;
}
