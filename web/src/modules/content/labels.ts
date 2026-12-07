import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  setLessonLabel as setLessonLabelServer,
} from "./labels.server";

const setLessonLabelFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => setLessonLabelServer(...(data.args as Parameters<typeof setLessonLabelServer>)));

export async function setLessonLabel(...args: Parameters<typeof setLessonLabelServer>): Promise<Awaited<ReturnType<typeof setLessonLabelServer>>> {
  return setLessonLabelFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof setLessonLabelServer>>>;
}
