import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";

import { requestSessionRecovery } from "@/modules/auth";

import { onIdentityChange } from "../client";
import { usePreviewAction, usePreviewStatus } from "../use-preview";

const DeveloperPreviewBar = lazy(() => import("./bar").then((m) => ({ default: m.DeveloperPreviewBar })));

const HIDDEN_KEY = "edra:developer-preview-hidden";

export function DeveloperPreviewFrame({ children }: { children: ReactNode }) {
  const status = usePreviewStatus();
  const { pending, run } = usePreviewAction();
  const preview = status.data?.available && status.data.active ? status.data : null;
  const active = Boolean(preview);
  // Remembered across reloads. The bar only renders after the browser-only status query, so reading storage here never mismatches the server render.
  const [hidden, setHiddenState] = useState(() => { try { return typeof window !== "undefined" && localStorage.getItem(HIDDEN_KEY) === "1"; } catch { return false; } });
  const setHidden = (update: boolean | ((value: boolean) => boolean)) => setHiddenState((value) => {
    const next = typeof update === "function" ? update(value) : update;
    try { if (next) localStorage.setItem(HIDDEN_KEY, "1"); else localStorage.removeItem(HIDDEN_KEY); } catch { /* Best effort. */ }
    return next;
  });

  useEffect(() => {
    if (!active) return;
    const toggle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === ".") {
        event.preventDefault();
        setHidden((value) => !value);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [active]);

  useEffect(() => onIdentityChange(() => window.location.reload()), []);
  useEffect(() => {
    if (!preview || preview.current.kind === "original") return;
    const remaining = new Date(preview.expiresAt).getTime() - Date.now();
    if (!Number.isFinite(remaining)) return;
    const timer = setTimeout(() => requestSessionRecovery("preview"), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [preview]);

  return (
    <>
      {preview && (
        <Suspense fallback={null}>
          <DeveloperPreviewBar
            preview={preview}
            hidden={hidden}
            onShow={() => setHidden(false)}
            pending={pending}
            run={run}
            refetch={status.refetch}
          />
        </Suspense>
      )}
      {!pending && children}
    </>
  );
}
