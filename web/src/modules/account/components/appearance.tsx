import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Segmented } from "@/components/shared/segmented";
import { SettingsRow } from "@/components/shared/settings-row";

const THEMES = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }] as const;
type Theme = (typeof THEMES)[number]["value"];
const subscribe = () => () => {};

/** Light, dark or the device's setting. Saved in this browser, like the theme itself. */
export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  // The stored theme is only known in the browser; render the control once mounted so it never flashes the wrong choice.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const value: Theme = theme === "light" || theme === "system" ? theme : "dark";
  return (
    <SettingsRow id="theme" title="Theme" description="Light, dark, or match your device.">
      {mounted ? <Segmented label="Theme" value={value} options={[...THEMES]} onChange={next => setTheme(next)} /> : <div className="h-8 w-52" aria-hidden="true" />}
    </SettingsRow>
  );
}
