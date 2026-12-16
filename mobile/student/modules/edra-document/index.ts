import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { StyleProp, ViewStyle } from "react-native";

/** Failure categories. They never include the URL or response details. */
export type DocumentFailureReason = "invalid" | "network" | "http" | "tooLarge" | "unsupported";

/** `onState` payload: `loading` per URL, then `ready` with the page count or `failed`. */
export type NativeDocumentState =
  | { state: "loading" }
  | { state: "ready"; pageCount: number }
  | { state: "failed"; reason: DocumentFailureReason };

export type EdraDocumentViewProps = {
  style?: StyleProp<ViewStyle>;
  /** Signed HTTPS URL of a PDF or image. Fetched without cookies or redirects; 25 MB maximum. */
  url: string;
  /** Screen reader label per page, with `{page}` and `{count}` placeholders. */
  pageLabelTemplate?: string;
  /** Screen reader label of the page list. */
  documentLabel?: string;
  onState: (event: { nativeEvent: NativeDocumentState }) => void;
};

let view: ComponentType<EdraDocumentViewProps> | null = null;

/**
 * Android only: the native PdfRenderer/bitmap document view. Resolved on first use, so importing this file on
 * iOS (where no view is registered) is safe; call it only on Android.
 */
export function loadEdraDocumentView(): ComponentType<EdraDocumentViewProps> {
  view ??= requireNativeView<EdraDocumentViewProps>("EdraDocument");
  return view;
}
