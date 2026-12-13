
import { useState } from "react";
import { MathText } from "@/components/shared/math-text";

import { ImageBadge } from "./badge";
import { imageIds, splitImages } from "./tokens";
import { ImageThumbs } from "./thumbs";
import { ImageViewer } from "./viewer";

/**
 * Stored question text or a choice, read-only: images show as chips that preview on hover and open the viewer.
 * `thumbnails` also lists them as thumbnails after the text.
 */
export function RichText({ value, thumbnails = false }: { value: string; thumbnails?: boolean }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const segments = splitImages(value);
  let position = 0;
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === "text") return <MathText key={index} value={segment.text} />;
        const number = position++;
        return <ImageBadge key={`${segment.id}-${index}`} id={segment.id} number={number + 1} onOpen={() => setViewing(number)} />;
      })}
      {thumbnails && <ImageThumbs ids={imageIds(value)} onOpen={setViewing} className="mt-2" />}
      {position > 0 && <ImageViewer ids={imageIds(value)} index={viewing} onIndexChange={setViewing} />}
    </>
  );
}
