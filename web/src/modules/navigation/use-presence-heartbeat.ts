import { useEffect } from "react";
import { useAuth } from "@/modules/auth";

const INTERVAL_MS = 45_000;
const THROTTLE_MS = 35_000;

function readLastBeat(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

function writeLastBeat(key: string, at: number) {
  try {
    window.localStorage.setItem(key, String(at));
  } catch {
    // Storage may be unavailable; in-memory throttling still limits this tab.
  }
}

/**
 * Emits throttled authenticated foreground activity heartbeats for staff and student web.
 * Cross-tab BroadcastChannel and localStorage throttling prevent redundant requests across tabs.
 */
export function usePresenceHeartbeat(surface: "staff" | "student", academyId: string | null) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    let active = true;
    let lastLocalBeat = 0;
    const scopeKey = `edra:presence:${userId}:${surface}:${academyId ?? "global"}`;
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("edra-presence") : null;

    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.key === scopeKey && typeof event.data?.at === "number") {
          lastLocalBeat = Math.max(lastLocalBeat, event.data.at);
        }
      };
    }

    async function beat(force = false) {
      if (!active || document.visibilityState !== "visible") return;
      const now = Date.now();
      const sharedLast = Math.max(lastLocalBeat, readLastBeat(scopeKey));
      if (!force && now - sharedLast < THROTTLE_MS) return;
      lastLocalBeat = now;
      writeLastBeat(scopeKey, now);
      channel?.postMessage({ key: scopeKey, at: now });
      try {
        await fetch("/api/presence/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ surface, academyId }),
        });
      } catch {
        // Presence failures are silent and never interrupt the active portal.
      }
    }

    void beat(false);
    const timer = window.setInterval(() => void beat(false), INTERVAL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void beat(false); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      channel?.close();
    };
  }, [userId, surface, academyId]);
}
