
import { useState } from "react";
import { MathText } from "@/components/shared/math-text";

import { ImageBadge } from "./badge";
import { imageIds, splitImages } from "./tokens";
import { ImageFigures, ImageThumbs } from "./thumbs";
import { ImageViewer } from "./viewer";

/**
 * Stored question text or a choice, read-only: images show as chips that preview on hover and open the viewer.
 * `images="thumbnails"` (or `thumbnails`) lists them as thumbnails after the text; `images="full"` renders them full-size below.
 */
export function RichText({ value, thumbnails = false, images }: { value: string; thumbnails?: boolean; images?: "none" | "thumbnails" | "full" }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const segments = splitImages(value);
  const ids = imageIds(value);
  const mode = images ?? (thumbnails ? "thumbnails" : "none");
  let position = 0;
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === "text") return <MathText key={index} value={segment.text} />;
        const number = position++;
        return <ImageBadge key={`${segment.id}-${index}`} id={segment.id} number={number + 1} onOpen={() => setViewing(number)} />;
      })}
      {mode === "thumbnails" && <ImageThumbs ids={ids} onOpen={setViewing} className="mt-2" />}
      {mode === "full" && <ImageFigures ids={ids} onOpen={setViewing} className="mt-3" />}
      {position > 0 && <ImageViewer ids={ids} index={viewing} onIndexChange={setViewing} />}
    </>
  );
}
