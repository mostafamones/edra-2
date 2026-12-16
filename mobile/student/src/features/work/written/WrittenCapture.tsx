import { randomUUID } from "expo-crypto";
import { getDocumentAsync } from "expo-document-picker";
import { File, FileMode, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as Picker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Alert, Image, Linking, StyleSheet, View } from "react-native";

import { Button, SPACING, Text } from "../../../design/index.ts";
import { Reported } from "../draft.ts";
import { CaptureError, checkSize, detectMime, fileName, makePdf } from "./capture.ts";

type Attachment = { uri: string; name: string; size: number; mime: string };
type Props = {
  disabled: boolean;
  /** `source` is "scan" only for the PDF built from this screen's scanned pages. */
  onAttach: (file: Attachment, source: "scan" | "file") => Promise<void>;
  /** Scanned pages not yet attached. The owner keeps them so they survive navigation and failed attaches. */
  pages?: string[];
  onPages?: (update: (pages: string[]) => string[]) => void;
  /** Changes whenever the draft accepts a file for this part, including after a retried change. */
  accepted?: number;
};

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

export function WrittenCapture({ disabled, onAttach, pages: owned, onPages, accepted = 0 }: Props) {
  const [own, setOwn] = useState<string[]>([]);
  const pages = owned ?? own;
  const setPages = onPages ?? setOwn;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(false);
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
    const result = await getDocumentAsync({ type: ["application/pdf", "image/*"], copyToCacheDirectory: true });
    if (!result.canceled) {
      const asset = result.assets[0];
      await attach(await inspect(asset.uri, asset.name));
    }
  }

  async function photo(source: "photos" | "camera" | "scan", index = pages.length) {
    const options: Picker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
    if (source !== "photos") {
      const permission = await Picker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setSettings(!permission.canAskAgain);
        throw new CaptureError("Camera access is off. Choose Photos or Files instead.");
      }
      if (!active.current) return;
    }
    const result = source === "photos"
      ? await Picker.launchImageLibraryAsync(options)
      : await Picker.launchCameraAsync(options);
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
  return (
    <View style={styles.group}>
      <View style={styles.actions}>
        <Button label="Files" variant="outline" disabled={locked} onPress={() => run(document)} />
        <Button label="Photos" variant="outline" disabled={locked} onPress={() => run(() => photo("photos"))} />
        <Button label="Camera" variant="outline" disabled={locked} onPress={() => run(() => photo("camera"))} />
        <Button label={pages.length ? "Add page" : "Scan"} variant="outline" disabled={locked} onPress={() => run(() => photo("scan"))} />
      </View>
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
        <Button label="Attach PDF" disabled={locked} onPress={() => run(async () => {
          const attached = pages;
          const file = await scanPdf(attached);
          if (!active.current) return;
          await onAttach(file, "scan");
          setPages(current => current.filter(page => !attached.includes(page)));
        })} />
      )}
      {busy && <Text accessibilityLiveRegion="polite">Preparing attachment…</Text>}
      {!!error && <Text accessibilityRole="alert" tone="destructive">{error}</Text>}
      {settings && <Button label="Open settings" variant="secondary" disabled={locked} onPress={() => run(Linking.openSettings)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: SPACING.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACING.xs },
  preview: { width: "100%", height: 300 },
});
