import { useMemo } from "react";
import { PixelRatio, View } from "react-native";

import { darkRuns, qrMatrix, QUIET_ZONE } from "./qr.ts";

/** The QR is always black on white, in light and dark appearance, for the highest scan contrast. */
const QR_DARK = "#000000";
const QR_LIGHT = "#FFFFFF";

/**
 * A scanner-compatible QR of the bare student code with its quiet zone. Modules snap to whole device pixels
 * so edges stay sharp; each row draws as a few rectangles. Hidden from screen readers: the readable code is
 * beside it.
 */
export function QrCode({
  payload,
  size,
  darkColor = QR_DARK,
  lightColor = QR_LIGHT,
  quietZone = QUIET_ZONE,
  rounded = false,
}: {
  payload: string;
  size: number;
  darkColor?: string;
  lightColor?: string;
  quietZone?: number;
  rounded?: boolean;
}) {
  const matrix = useMemo(() => qrMatrix(payload), [payload]);
  const runs = useMemo(() => darkRuns(matrix), [matrix]);
  const total = matrix.size + quietZone * 2;
  const pixel = 1 / PixelRatio.get();
  const module = Math.max(pixel, Math.floor(PixelRatio.getPixelSizeForLayoutSize(size / total)) * pixel);
  const side = module * total;
  const radius = rounded ? module * 0.36 : 0;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      // Never mirrored in a right-to-left layout.
      style={{ width: side, height: side, backgroundColor: lightColor, direction: "ltr" }}
    >
      {runs.map((run) => (
        <View
          key={`${run.row}:${run.column}`}
          style={{
            position: "absolute",
            top: (run.row + quietZone) * module,
            left: (run.column + quietZone) * module,
            width: run.length * module,
            height: module,
            backgroundColor: darkColor,
            borderRadius: radius,
          }}
        />
      ))}
    </View>
  );
}
