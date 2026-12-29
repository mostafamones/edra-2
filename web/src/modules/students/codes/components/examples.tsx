import { Badge } from "@/components/ui/badge";

import { exampleStudentCodes, parseStudentCodePattern } from "../pattern";

/** Illustrative codes for a format; reserves nothing. Renders nothing for an invalid format. */
export function PatternExamples({ pattern, compact = false, inline = false }: { pattern: string; compact?: boolean; inline?: boolean }) {
  const parsed = parseStudentCodePattern(pattern);
  if (!parsed.ok) return null;
  const [first, second, third, last] = exampleStudentCodes(parsed.value);
  const codes = (compact ? [first, second] : [first, second, third]).filter(Boolean);
  if (inline) {
    // Codes that don't fit on the one visible line wrap out of sight, so a narrow field shows one example, never a clipped one.
    return (
      <span className="flex h-4 min-w-0 flex-wrap justify-end gap-x-2 overflow-hidden font-mono text-xs leading-4 text-muted-foreground">
        {[first, second].filter(Boolean).map((code) => <span key={code} className="whitespace-nowrap">{code}</span>)}
      </span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {codes.map((code) => <Badge key={code} variant="outline" className="font-mono">{code}</Badge>)}
      {!compact && last && <><span aria-hidden="true">…</span><Badge variant="outline" className="font-mono">{last}</Badge></>}
      {!compact && <span>{parsed.value.capacity.toLocaleString("en")} possible codes</span>}
    </div>
  );
}
