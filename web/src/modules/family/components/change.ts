import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAcademyScope } from "@/modules/auth";

import { fetchMessageSettings } from "../actions";
import { parentReportKeys } from "../queries";
import type { MessageSettings } from "../sender.server";
import type { FamilyResult } from "../types";

export function messageSettingsOptions(academyId: string) {
  return queryOptions({
    queryKey: parentReportKeys.settings(academyId),
    queryFn: async () => { const result = await fetchMessageSettings(academyId); if (!result.ok) throw new Error(result.message); return result.data; },
  });
}

/** Runs a settings change and adopts the returned settings; failures show their message. */
export function useSettingsChange(academyId: string) {
  const client = useQueryClient();
  const isCurrent = useAcademyScope();
  return useMutation({
    mutationFn: async (run: () => Promise<FamilyResult<MessageSettings>>) => {
      const result = await run();
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    onSuccess: settings => { if (isCurrent(academyId)) client.setQueryData(parentReportKeys.settings(academyId), settings); },
    onError: error => { if (isCurrent(academyId)) toast.error(error.message); },
  });
}

