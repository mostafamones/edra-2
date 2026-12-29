import type { ComponentProps } from "react";
import { Calendar } from "@/components/ui/calendar";
import { useWeekStart } from "@/modules/account/browser";

/** The shadcn calendar with weeks starting on the viewer's chosen day (Preferences → Week starts on). */
export function AppCalendar(props: ComponentProps<typeof Calendar>) {
  const { day } = useWeekStart();
  return <Calendar weekStartsOn={day} {...props} />;
}
