import { Badge } from "@/components/ui/badge";
import type { Classification, LessonType } from "../fields";

/** A lesson's type as a badge; an entry missing from its catalog is skipped. */
export function LessonClassBadges({ value, types }: { value: Classification; types: readonly LessonType[] }) {
  const type = value.typeId ? types.find(entry => entry.id === value.typeId) : undefined;
  return type ? <Badge variant="outline" dir="auto"><span className="sr-only">Type: </span>{type.name}</Badge> : null;
}
