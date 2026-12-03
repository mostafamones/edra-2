import type { RefObject } from "react";
import { copyText } from "@/lib/clipboard";
import type { StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { useAcademyScope } from "@/modules/auth";
import { getStudentEnrollmentSettings } from "./actions";

export function useStudentInviteCommands(academy: AcademyEntry | null, dialog: RefObject<HTMLElement | null>): StructuredCommand[] {
  const isCurrent = useAcademyScope();
  if (!academy) return [];

  return [{
    id: "student-invite", name: "invite students", title: "Copy student invite link", submitLabel: "Copy link",
    args: [], instant: true,
    run: async () => {
      // Read on demand in case the link was reset since the enrollment page loaded.
      const link = getStudentEnrollmentSettings(academy.id).catch(() => null).then(result => {
        if (!isCurrent(academy.id)) throw new Error("The active academy changed.");
        if (!result?.ok) throw new Error("Couldn’t load the student invite link. Try again.");
        if (!result.settings.link) throw new Error("No student invite link is available.");
        return result.settings.link;
      });
      try {
        await copyText(link, dialog.current ?? document.body);
        return { ok: true, message: "Student invite link copied." };
      } catch {
        const message = await link.then(
          () => "Couldn’t copy the student invite link. Try again.",
          (error: Error) => error.message,
        );
        return { ok: false, message };
      }
    },
  }];
}
