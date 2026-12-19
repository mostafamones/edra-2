import { randomUUID } from "expo-crypto";
import { getDocumentAsync } from "expo-document-picker";
import { File, FileMode, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as Picker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Alert, Image, Keyboard, Linking, Platform, StyleSheet, View } from "react-native";

import { Button, SPACING, Text } from "../../../design/index.ts";
import { Reported } from "../draft.ts";
import { UploadSheet, type UploadOption } from "./UploadSheet.tsx";
import { CaptureError, checkSize, detectMime, fileName, makePdf } from "./capture.ts";

/** iOS can't present a picker over a sheet that is still dismissing. */
const SHEET_DISMISS_MS = 450;

type Attachment = { uri: string; name: string; size: number; mime: string };
type Props = {
  /** Read only: nothing can change. */
  disabled: boolean;
  /** The part is at its file limit: no new files or scans, but Text and removing pending pages stay available. */
  full?: boolean;
  /** `source` is "scan" only for the PDF built from this screen's scanned pages. */
  onAttach: (file: Attachment, source: "scan" | "file") => Promise<void>;
  /** Scanned pages not yet attached. The owner keeps them so they survive navigation and failed attaches. */
  pages?: string[];
  onPages?: (update: (pages: string[]) => string[]) => void;
  /** Changes whenever the draft accepts a file for this part, including after a retried change. */
  accepted?: number;
  /** Offered in the Upload sheet when the part can also take typed answers. */
  onText?: () => void;
  /**
   * Wraps each system presentation (document picker, photo library, camera and its permission prompt, and the Open
   * settings shortcut after a denied permission) so a timed
   * exam does not count it as leaving the app. Called right before the launch; the returned function runs when it
   * resolves, is cancelled or fails.
   */
  present?: (kind: "documents" | "photos" | "camera" | "scanner" | "system") => () => void;
};

async function presenting<T>(present: Props["present"], kind: "documents" | "photos" | "camera" | "scanner" | "system", launch: () => Promise<T>) {
  const end = present?.(kind);
  try {
    return await launch();
  } finally {
    end?.();
  }
}

async function inspect(uri: string, name?: string | null): Promise<Attachment> {
  const file = new File(uri);
  const size = file.size;
  checkSize(size);
  const handle = file.open(FileMode.ReadOnly);
  try {
    const mime = detectMime(await handle.readBytes(Math.min(size, 256)));
    return { uri, name: fileName(name || file.name, mime), size, mime };
  } finally {
    handle.close();
  }
}

async function scanPage(asset: Picker.ImagePickerAsset) {
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    if (Math.max(asset.width, asset.height) > 1800) {
      context.resize(asset.width > asset.height ? { width: 1800 } : { height: 1800 });
    }
    const image = await context.renderAsync();
    try {
      return (await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.78 })).uri;
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

async function scanPdf(pages: string[]) {
  const bytes = await makePdf(pages, uri => new File(uri).bytes());
  const result = new File(Paths.cache, `${randomUUID()}.pdf`);
  result.create();
  await result.write(bytes);
  return inspect(result.uri, "Written work.pdf");
}

export function WrittenCapture({ disabled, onAttach, pages: owned, onPages, accepted = 0, onText, full = false, present }: Props) {
  const [own, setOwn] = useState<string[]>([]);
  const pages = owned ?? own;
  const setPages = onPages ?? setOwn;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(false);
  const [sheet, setSheet] = useState(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pending.current !== null) clearTimeout(pending.current);
  }, []);
  const afterClosing = (action: () => void) => {
    if (pending.current !== null) return;
    setSheet(false);
    pending.current = setTimeout(() => {
      pending.current = null;
      action();
    }, Platform.OS === "ios" ? SHEET_DISMISS_MS : 0);
  };
  const active = useRef(false);
  const seen = useRef(accepted);
  useEffect(() => {
    active.current = !disabled;
    return () => { active.current = false; };
  }, [disabled]);
  useEffect(() => {
    // A file was accepted elsewhere (for example by Retry change): earlier capture errors are stale.
    if (seen.current === accepted) return;
    seen.current = accepted;
    setError("");
    setSettings(false);
  }, [accepted]);

  async function run(action: () => Promise<void>) {
    if (busy || disabled) return;
    setBusy(true);
    setError("");
    setSettings(false);
    try {
      await action();
    } catch (reason) {
      // The draft shows its own reason (editor moved, refusal, Retry change); don't replace it with a generic one.
      if (!(reason instanceof Reported))
        setError(reason instanceof CaptureError ? reason.message : "Couldn’t attach the file. Try again or choose another file.");
    } finally {
      setBusy(false);
    }
  }

  async function attach(file: Attachment) {
    if (active.current) await onAttach(file, "file");
  }

  async function document() {
    const result = await presenting(present, "documents", () => getDocumentAsync({ type: ["application/pdf", "image/*"], copyToCacheDirectory: true }));
    if (!result.canceled) {
      const asset = result.assets[0];
      await attach(await inspect(asset.uri, asset.name));
    }
  }

  async function photo(source: "photos" | "camera" | "scan", index = pages.length) {
    const options: Picker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
    if (source !== "photos") {
      const permission = await presenting(present, source === "scan" ? "scanner" : "camera", () => Picker.requestCameraPermissionsAsync());
      if (!permission.granted) {
        setSettings(!permission.canAskAgain);
        throw new CaptureError("Camera access is off. Choose Photos or Files instead.");
      }
      if (!active.current) return;
    }
    const kind = source === "photos" ? "photos" : source === "scan" ? "scanner" : "camera";
    const result = await presenting(present, kind, () => source === "photos"
      ? Picker.launchImageLibraryAsync(options)
      : Picker.launchCameraAsync(options));
    if (result.canceled || !active.current) return;
    const asset = result.assets[0];
    if (source === "scan") {
      const uri = await scanPage(asset);
      setPages(current => [...current.slice(0, index), uri, ...current.slice(index + 1)]);
    } else {
      await attach(await inspect(asset.uri, asset.fileName));
    }
  }

  const locked = disabled || busy;
  const capped = locked || full;
  // File sources close at the file limit; Text never adds a file.
  const options: UploadOption[] = [
    { label: "Files", icon: "folder-01", onPress: () => void run(document), disabled: locked || full },
    { label: "Photos", icon: "image-01", onPress: () => void run(() => photo("photos")), disabled: locked || full },
    { label: "Camera", icon: "camera-01", onPress: () => void run(() => photo("camera")), disabled: locked || full },
    { label: "Scan", icon: "file-scan", onPress: () => void run(() => photo("scan")), disabled: locked || full },
  ];
  if (onText) options.push({ label: "Text", icon: "text-font", onPress: onText, disabled: locked });
  return (
    <View style={styles.group}>
      {pages.map((uri, index) => (
        <View key={uri} style={styles.group}>
          <Image source={{ uri }} resizeMode="contain" style={styles.preview} accessible accessibilityLabel={`Scanned page ${index + 1}`} />
          <View style={styles.actions}>
            <Text>Page {index + 1}</Text>
            <Button label="Retake" accessibilityLabel={`Retake page ${index + 1}`} variant="secondary" disabled={locked}
              onPress={() => run(() => photo("scan", index))} />
            <Button label="Remove" accessibilityLabel={`Remove page ${index + 1}`} variant="ghost" disabled={locked}
              onPress={() => Alert.alert(`Remove page ${index + 1}?`, undefined, [
                { text: "Cancel", style: "cancel" },
                { text: "Remove", style: "destructive", onPress: () => {
                  setError("");
                  setSettings(false);
                  setPages(current => current.filter(page => page !== uri));
                } },
              ])} />
          </View>
        </View>
      ))}
      {pages.length > 0 && (
        <View style={styles.actions}>
          <Button label="Add page" variant="outline" disabled={capped} onPress={() => run(() => photo("scan"))} />
          <Button label="Attach PDF" disabled={capped} onPress={() => run(async () => {
            const attached = pages;
            const file = await scanPdf(attached);
            if (!active.current) return;
            await onAttach(file, "scan");
            setPages(current => current.filter(page => !attached.includes(page)));
          })} />
        </View>
      )}
      <View style={styles.actions}>
        <Button label="Upload" leadingIcon="add-01" variant="secondary" disabled={locked || (full && !onText)}
          onPress={() => {
            Keyboard.dismiss();
            setSheet(true);
          }} />
      </View>
      {busy && <Text accessibilityLiveRegion="polite">Preparing attachment…</Text>}
      {!!error && <Text accessibilityRole="alert" tone="destructive">{error}</Text>}
      {settings && <Button label="Open settings" variant="secondary" disabled={locked} onPress={() => run(() => presenting(present, "system", () => Linking.openSettings()))} />}
      <UploadSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        options={options.map((option) => ({ ...option, onPress: () => afterClosing(option.onPress) }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: SPACING.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACING.xs },
  preview: { width: "100%", height: 300 },
});
