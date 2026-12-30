import { createFileRoute } from "@tanstack/react-router";
import { SettingsEntry } from "@/routes/-components/settings-entry";

/** Settings open over the staff page they are chosen from; this address alone opens them over Home. */
export const Route = createFileRoute("/app/$academySlug/manage/academy/enrollment/")({ component: SettingsEntry });
