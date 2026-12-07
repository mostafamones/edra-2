// Preview history has no classified revisions.
const catalog = { data: [] };
export const useLessonFields = () => catalog;
export const useLessonTypes = () => catalog;
export const lessonTypesKey = (academyId: string) => ["content", academyId, "types"];
export const saveLessonType = async () => ({ ok: false as const, message: "Preview only. Changes are not saved." });
export const retireLessonType = saveLessonType;
