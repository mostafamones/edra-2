import { createServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import type { LessonField, LessonType } from "./fields";
import {
  readLessonFields as readLessonFieldsServer, readLessonTypes as readLessonTypesServer, retireLessonField as retireLessonFieldServer, retireLessonType as retireLessonTypeServer,
  saveLessonField as saveLessonFieldServer, saveLessonType as saveLessonTypeServer,
} from "./fields.server";

const loadFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ academyId: z.guid() }))
  .handler(({ data }) => readLessonFieldsServer(data.academyId));
const saveFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => saveLessonFieldServer(data.args[0]));
const retireFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => retireLessonFieldServer(data.args[0]));

export const loadLessonFields = (academyId: string) => loadFn({ data: { academyId } }) as Promise<LessonField[]>;
export const saveLessonField = (value: { academyId: string; fieldId: string; name: string }) => saveFn({ data: { args: [value] } }) as ReturnType<typeof saveLessonFieldServer>;
export const retireLessonField = (value: { academyId: string; fieldId: string }) => retireFn({ data: { args: [value] } }) as ReturnType<typeof retireLessonFieldServer>;

/** Under the content root, so existing content invalidation refreshes it too. */
export const lessonFieldsKey = (academyId: string) => ["content", academyId, "fields"];
export const useLessonFields = (academyId: string) => useQuery({ queryKey: lessonFieldsKey(academyId), queryFn: () => loadLessonFields(academyId) });

const loadTypesFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ academyId: z.guid() }))
  .handler(({ data }) => readLessonTypesServer(data.academyId));
const saveTypeFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => saveLessonTypeServer(data.args[0]));
const retireTypeFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => retireLessonTypeServer(data.args[0]));

export const loadLessonTypes = (academyId: string) => loadTypesFn({ data: { academyId } }) as Promise<LessonType[]>;
export const saveLessonType = (value: { academyId: string; typeId: string; name: string }) => saveTypeFn({ data: { args: [value] } }) as ReturnType<typeof saveLessonTypeServer>;
export const retireLessonType = (value: { academyId: string; typeId: string }) => retireTypeFn({ data: { args: [value] } }) as ReturnType<typeof retireLessonTypeServer>;

export const lessonTypesKey = (academyId: string) => ["content", academyId, "types"];
export const useLessonTypes = (academyId: string) => useQuery({ queryKey: lessonTypesKey(academyId), queryFn: () => loadLessonTypes(academyId) });
