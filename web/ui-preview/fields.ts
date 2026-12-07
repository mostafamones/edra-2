import type { UnitField, UnitType } from "../src/modules/content/fields";
// Synthetic catalogs: history names fall back to "Unavailable" without server reads.
export const useUnitFields = (_academyId: string) => ({ data: [] as UnitField[] });
export const useUnitTypes = (_academyId: string) => ({ data: [] as UnitType[] });
