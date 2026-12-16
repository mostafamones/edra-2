import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import {
  loadEdraDocumentView,
  type DocumentFailureReason,
  type NativeDocumentState,
} from "../../../modules/edra-document/index.ts";
import { LoadingState } from "../../design/index.ts";

export type { DocumentFailureReason };

type Props = {
  /** Signed HTTPS URL of the lesson PDF or image. A new value loads it again. */
  url: string;
  /** Called once per URL when the document can't be downloaded or opened. The parent shows the error. */
  onFailure: (reason: DocumentFailureReason) => void;
};

/**
 * Android in-app viewer for a private lesson document (local `edra-document` module: PdfRenderer for PDFs,
 * bitmaps for images). Fills its parent and shows a loading state until the first page can render.
 *
 * The native view downloads the URL itself with no cookies, redirects or HTTP cache, rejects bodies over
 * 25 MB, unlinks its private temporary file once the document is open (and on any failure), and cancels the
 * transfer and frees pages on unmount. Nothing is retained, shared or handed to another app, and the URL is
 * never logged. Authorization, expiry and iOS belong to the parent; render this only on Android.
 */
export function AndroidDocument({ url, onFailure }: Props) {
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const failureRef = useRef(onFailure);
  failureRef.current = onFailure;
  /** The URL whose failure was already reported, so a repeated event can't call the parent twice. */
  const reported = useRef<string | null>(null);

  useEffect(() => {
    setPhase("loading");
    reported.current = null;
  }, [url]);

  const onState = useCallback(
    ({ nativeEvent }: { nativeEvent: NativeDocumentState }) => {
      switch (nativeEvent.state) {
        case "loading":
          setPhase("loading");
          break;
        case "ready":
          setPhase("ready");
          break;
        case "failed":
          setPhase("failed");
          if (reported.current !== url) {
            reported.current = url;
            failureRef.current(nativeEvent.reason);
          }
          break;
      }
    },
    [url],
  );

  if (Platform.OS !== "android") return null;
  const NativeDocument = loadEdraDocumentView();

  return (
    <View style={styles.fill}>
      <NativeDocument
        style={styles.fill}
        url={url}
        documentLabel="Document"
        pageLabelTemplate="Page {page} of {count}"
        onState={onState}
      />
      {phase !== "loading" ? null : (
        <View style={styles.overlay} pointerEvents="none">
          <LoadingState label="Loading document" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
});
