import { useMemo } from "react";
import { normalizeMathSource, renderMath, splitMath, type MathSegment } from "@/lib/math";
import { cn } from "@/lib/utils";

function directionOf(segments: MathSegment[]): "rtl" | "ltr" {
  let prose = "";
  for (const segment of segments) if (segment.kind !== "math") prose += segment.value;
  const firstLetter = /\p{L}/u.exec(prose)?.[0];
  return firstLetter && /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(firstLetter) ? "rtl" : "ltr";
}

/** Editable storage stays LaTeX; display uses native, accessible MathML and isolated equation direction. */
export function MathText({ value, className }: { value: string; className?: string }) {
  const { segments, dir } = useMemo(() => {
    const parsed = splitMath(normalizeMathSource(value));
    const rendered = parsed.map(segment => {
      if (segment.kind !== "math") return { ...segment, html: undefined };
      try { return { ...segment, html: renderMath(segment.value, segment.display) }; }
      catch { return { ...segment, html: undefined }; }
    });
    return { segments: rendered, dir: directionOf(parsed) };
  }, [value]);
  return <span dir={dir} className={cn("whitespace-pre-wrap break-words leading-loose [&_math]:[math-style:normal]", className)}>
    {segments.map((segment, index) => segment.kind === "math" && segment.html
      ? <bdi key={index} dir="ltr" className={cn("align-middle whitespace-normal [unicode-bidi:isolate]", segment.display ? "block w-max min-w-full py-2 text-center" : "inline-block px-1 py-1")}
          dangerouslySetInnerHTML={{ __html: segment.html }} />
      : <span key={index}>{segment.kind === "math" ? segment.source : segment.value}</span>)}
  </span>;
}
