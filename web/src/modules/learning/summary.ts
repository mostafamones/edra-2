type Groups<T> = { items: T[] | null }[];

/** Share of mandatory finalized sessions attended (late counts as attended; excused is left out), or null with none. */
export function attendanceRate(groups: Groups<{ status: "present" | "late" | "absent" | "excused"; mandatory: boolean }>) {
  const counted = groups.flatMap((group) => group.items ?? []).filter((item) => item.mandatory && item.status !== "excused");
  if (!counted.length) return null;
  return { rate: Math.round((counted.filter((item) => item.status !== "absent").length / counted.length) * 100), attended: counted.filter((item) => item.status !== "absent").length, total: counted.length };
}

/** Mean announced score as a percentage across every result with a positive maximum, or null with none. */
export function resultsAverage(groups: Groups<{ total: string; maxScore: string }>) {
  const scored = groups.flatMap((group) => group.items ?? []).filter((item) => Number(item.maxScore) > 0);
  if (!scored.length) return null;
  return { average: Math.round(scored.reduce((sum, item) => sum + Number(item.total) / Number(item.maxScore), 0) / scored.length * 100), count: scored.length };
}
