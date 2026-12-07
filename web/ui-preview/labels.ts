// Preview catalog has no labels; nothing reaches Supabase.
export const labelsQueryKey = (academyId: string, domain: string) => ["labels", academyId, domain] as const;
export const loadLabels = async () => [];
export const useLabels = () => ({ data: [], isPending: false });
export const setLessonLabel = async () => ({ ok: false as const, message: "Preview only. Changes are not saved." });
