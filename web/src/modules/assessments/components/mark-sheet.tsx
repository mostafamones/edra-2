import type { AcademyEntry } from "@/modules/academies";
import type { AssessmentListItem } from "../types";
import { QuickEditSheet } from "./quick-edit";

/** The quick-edit sheet opened on Mark, over whatever page is showing (the search menu's /mark). */
export function MarkSheet({ academy, item, onClose }: { academy: AcademyEntry; item: AssessmentListItem; onClose: () => void }) {
  return <QuickEditSheet academy={academy} row={{ item, href: "", audience: "" }} tab="mark" opener={null} onClose={onClose} />;
}
