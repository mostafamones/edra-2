import { concernLinkKindSchema, type ConcernLink, type ConcernRecordRef } from "./validation";

/** Concern record references use the shared record model; commands take `{kind, id}` of the current kinds. */
export {
  RECORD_KIND_ICONS, RECORD_KIND_LABELS, UNAVAILABLE_RECORD_ICON, addRecord, recordAvailable, recordFacts, recordKey, recordSubtitle, recordTarget,
} from "@/components/shared/records/model";
export const recordRef = (record: ConcernLink): ConcernRecordRef => ({ kind: concernLinkKindSchema.parse(record.kind), id: record.id });
