import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { changeCurriculum as changeCurriculumServer, createScopedSection as createScopedSectionServer, setPlannedDate as setPlannedDateServer, type CurriculumCommand } from "./curriculum.server";

const changeFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => changeCurriculumServer(data.args[0]));
const plannedFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => setPlannedDateServer(data.args[0]));

const scopedFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => createScopedSectionServer(data.args[0]));

export type { CurriculumCommand };
export const createScopedSection = (value: { academyId: string; yearId: string; levelId: string; trackId: string | null; sectionId: string; name: string }) =>
  scopedFn({ data: { args: [value] } }) as ReturnType<typeof createScopedSectionServer>;
export const changeCurriculum = (command: CurriculumCommand) => changeFn({ data: { args: [command] } }) as ReturnType<typeof changeCurriculumServer>;
export const setPlannedDate = (value: { academyId: string; lessonId: string; date: string | null }) => plannedFn({ data: { args: [value] } }) as ReturnType<typeof setPlannedDateServer>;
