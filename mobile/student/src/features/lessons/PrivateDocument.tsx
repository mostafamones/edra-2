import { useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { WebView } from "react-native-webview";
import { isRefusal, type PlaybackService } from "../../api/studentPlayback.ts";
import type { AccountScope } from "../../core/scope.ts";
import { InlineFeedback, SPACING, Text } from "../../design/index.ts";
import type { PlayerItem } from "../player/playerModel.ts";

type Props = { service: PlaybackService; scope: AccountScope; item: PlayerItem; onRefused: () => void };

/** Never hand a signed link to an external viewer. Detach the viewer when the account or authorization ends. */
export function PrivateDocument({ service, scope, item, onRefused }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refused = useRef(onRefused);
  refused.current = onRefused;
  const { academyId, lessonId, itemId } = item;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      controller.abort();
      clearTimeout(timer);
      setUrl(null);
      setError("Reopen this document to continue.");
    };
    scope.signal.addEventListener("abort", stop);
    const listener = AppState.addEventListener("change", (state) => { if (state === "background") stop(); });
    setError(null);
    setUrl(null);
    void (async () => {
      const result = await service.authorize({ scope, academyId, lessonId, signal }, itemId);
      if (signal.aborted || !scope.isActive) return;
      if (!result.ok || result.value.kind !== "document") {
        if (!result.ok && isRefusal(result.failure)) refused.current();
        setError("Couldn't open this document.");
        return;
      }
      const material = result.value;
      const remaining = Date.parse(material.expiresAt) - Date.now();
      if (remaining <= 0) return stop();
      timer = setTimeout(stop, remaining);
      // Android WebView sends unsupported files to the system download manager. Never give it those URLs.
      if (Platform.OS === "android") {
        const response = await fetch(material.url, { method: "HEAD", signal, credentials: "omit", redirect: "error" });
        if (signal.aborted || !scope.isActive) return;
        if (!response.ok || !/^image\/(png|jpeg|webp)\b/i.test(response.headers.get("content-type") ?? "")) {
          setError("This document can't be displayed on this device.");
          return;
        }
      }
      setUrl(material.url);
    })().catch(() => { if (!signal.aborted) setError("Couldn't open this document."); });
    return () => {
      controller.abort();
      clearTimeout(timer);
      listener.remove();
      scope.signal.removeEventListener("abort", stop);
    };
  }, [academyId, lessonId, itemId, service, scope, attempt]);
  return <View style={{ flex: 1, padding: SPACING.md, gap: SPACING.md }}>
    <Text variant="section">{item.title}</Text>
    {error ? <InlineFeedback tone="warning" title={error} actionLabel="Try again" onAction={() => setAttempt((n) => n + 1)} /> : url ? (
      <WebView source={{ uri: url }} incognito cacheEnabled={false} javaScriptEnabled={false} allowFileAccess={false}
        sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} allowsLinkPreview={false} allowsBackForwardNavigationGestures={false}
        originWhitelist={["*"]} onShouldStartLoadWithRequest={(request) => request.url === url}
        onOpenWindow={() => {}} onError={() => setError("Couldn't open this document.")}
        onHttpError={() => setError("Couldn't open this document.")} />
    ) : <Text variant="body">Opening document…</Text>}
  </View>;
}
