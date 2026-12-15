import { useState, type RefObject } from "react";
import { RecordSearch as SharedRecordSearch, type RecordKeys } from "@/components/shared/records/search";
import { useConcernLinkCandidates, type ConcernScope } from "../queries";
import type { ConcernLink } from "../validation";

export type { RecordKeys };
export type SearchProps = {
  scope: ConcernScope; concernId: string | null; chosen: ConcernLink[]; linked?: ConcernLink[]; onPick: (record: ConcernLink) => void;
};

/** Concern record search: the shared record search over this concern's candidates, marking records linked to it. */
export function RecordSearch({ scope, concernId, inline, ...props }: SearchProps & {
  back?: () => void; inline?: { query: string; keys: RefObject<RecordKeys | null> };
}) {
  const [text, setText] = useState("");
  const query = inline?.query ?? text;
  const search = useConcernLinkCandidates(scope, concernId, query);
  return <SharedRecordSearch {...props} query={query} onQueryChange={setText} search={search} linkedLabel="Linked to this concern"
    inline={inline ? { keys: inline.keys } : undefined} />;
}
