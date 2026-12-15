import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

/** iOS has no live regions: announce status and failures explicitly. Android uses the views' live regions. */
export function useAnnounce(message: string | null | undefined): void {
  useEffect(() => {
    if (message && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}

export function announce(message: string | null | undefined): void {
  if (message && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
}

/** True while the app is in the foreground. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => subscription.remove();
  }, []);
  return active;
}

/** The current time, re-read every second while `enabled` (countdowns). */
export function useNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

/** Android hardware back steps back inside the flow first; `back()` returns false when the flow should close. */
export function useHardwareBack(back: () => boolean, close: () => void): void {
  const latest = useRef({ back, close });
  latest.current = { back, close };
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!latest.current.back()) latest.current.close();
      return true;
    });
    return () => subscription.remove();
  }, []);
}

/** `m:ss` for a positive number of milliseconds. */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
