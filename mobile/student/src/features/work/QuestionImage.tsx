import { useEffect, useState } from "react";
import { Image, Modal, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Text, useTheme } from "../../design/index.ts";
import type { Draft } from "./draft.ts";
import { needsImageRefresh, type QuestionImages } from "../../api/work.ts";
export type ImageSource = Draft | { loadImage: (id: string) => Promise<QuestionImages> };
export function Prompt({ draft, text }: { draft: ImageSource; text: string }) {
  return (
    <View style={{ gap: 8, flexShrink: 1 }}>
      {text
        .split(/\{\{image:([\da-f-]{36})\}\}/i)
        .map((part, i) => (i % 2 ? <Figure key={i + part} draft={draft} id={part} /> : part.trim() ? <Text key={i}>{part}</Text> : null))}
    </View>
  );
}
function Figure({ draft, id }: { draft: ImageSource; id: string }) {
  const [signed, set] = useState<QuestionImages | null>();
  const [revision, retry] = useState(0);
  const [zoom, show] = useState(0);
  const { width, height } = useWindowDimensions();
  const { colors } = useTheme();
  useEffect(() => {
    let current = true;
    set(undefined);
    const done = (v?: QuestionImages) => {
      if (current && (!("active" in draft) || draft.active)) set(v ?? null);
    };
    const request = "loadImage" in draft ? draft.loadImage(id) : draft.service.images(draft.call, draft.token, [id]);
    void request.then(
      (response) => done(response),
      () => done(),
    );
    return () => {
      current = false;
    };
  }, [id, draft, revision]);
  const url = signed?.urls[id];
  function refresh() {
    set(undefined);
    retry((revision) => revision + 1);
  }
  function enlarge(level: number) {
    if (signed && needsImageRefresh(signed.expiresAt)) refresh();
    show(level);
  }
  const status = signed === undefined ? <Text>Loading image…</Text> : (
    <View>
      <Text>Image unavailable</Text>
      <Button label="Retry image" variant="outline" onPress={refresh} />
    </View>
  );
  const image = (w: number | "100%", h: number) => (
    <Image source={{ uri: url, cache: "reload" }} resizeMode="contain" style={{ width: w, height: h }} onError={() => set((current) => current === signed ? null : current)} />
  );
  return (
    <>
      {!zoom && (url ? <Pressable accessibilityRole="button" accessibilityLabel="Enlarge question image" onPress={(event) => {
        event.stopPropagation();
        enlarge(1);
      }}>
        {image("100%", 180)}
      </Pressable> : status)}
      {zoom > 0 && (
        <Modal onRequestClose={() => show(0)}>
          <SafeAreaView style={{ backgroundColor: colors.background, flex: 1 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
              <Button variant="ghost" label="Close" onPress={() => show(0)} />
              {url && <Button label={zoom === 1 ? "Zoom in" : "Zoom out"} onPress={() => enlarge(zoom === 1 ? 2 : 1)} />}
            </View>
            {url ? <ScrollView>
              <ScrollView horizontal>{image(width * zoom, (height - 140) * zoom)}</ScrollView>
            </ScrollView> : status}
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}
