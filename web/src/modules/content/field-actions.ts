import { createServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import type { UnitField } from "./fields";
import { readUnitFields as readUnitFieldsServer, retireUnitField as retireUnitFieldServer, saveUnitField as saveUnitFieldServer } from "./fields.server";

const loadFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ academyId: z.guid() }))
  .handler(({ data }) => readUnitFieldsServer(data.academyId));
const saveFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => saveUnitFieldServer(data.args[0]));
const retireFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => retireUnitFieldServer(data.args[0]));

export const loadUnitFields = (academyId: string) => loadFn({ data: { academyId } }) as Promise<UnitField[]>;
export const saveUnitField = (value: { academyId: string; fieldId: string; optionId?: string; name: string }) => saveFn({ data: { args: [value] } }) as ReturnType<typeof saveUnitFieldServer>;
export const retireUnitField = (value: { academyId: string; fieldId: string; optionId?: string }) => retireFn({ data: { args: [value] } }) as ReturnType<typeof retireUnitFieldServer>;

/** Under the content root, so existing content invalidation refreshes it too. */
export const unitFieldsKey = (academyId: string) => ["content", academyId, "fields"];
export const useUnitFields = (academyId: string) => useQuery({ queryKey: unitFieldsKey(academyId), queryFn: () => loadUnitFields(academyId) });

