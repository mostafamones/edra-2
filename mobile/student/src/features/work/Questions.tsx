import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Button, Text, useTheme } from "../../design/index.ts";
import type { Part, Question } from "../../api/work.ts";
import { Prompt } from "./QuestionImage.tsx";
import type { Draft } from "./draft.ts";
import { answerable, answered, mode, partProgress, review, stepAt, steps, tally, type Step } from "./work.ts";
import { WrittenCapture } from "./written/WrittenCapture.tsx";

const letter = (n: number) => String.fromCharCode(64 + n);
function response(q: Question, value?: string | null) {
  const c = q.choices.find((c) => c.id === value);
  return c ? `${letter(c.position)}  ${c.label}` : value || "Blank";
}
type Scans = Record<string, { pages: string[]; epoch: string }>;
const amount = (item: { points: string | null }) => (item.points == null ? null : Number(item.points));
const points = (item: { points: string | null }) => {
  const n = amount(item);
  return n == null ? "" : `${n} ${n === 1 ? "pt" : "pts"}`;
};
const spoken = (item: { points: string | null }) => {
  const n = amount(item);
  return n == null ? "" : `, ${n} ${n === 1 ? "point" : "points"}`;
};
/**
 * Android only: the assignment modal's window doesn't avoid the keyboard, so the answer can scroll past it far
 * enough to reach Upload. iOS avoids it with the modal's KeyboardAvoidingView and the scroll view's insets.
 */
export function useAndroidKeyboard() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const shown = Keyboard.addListener("keyboardDidShow", (e) => setHeight(e.endCoordinates.height));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}
/** Compact heading: "Part / Q1" leading, points (or Excluded) trailing beside any action. Spoken in full. */
function Heading({ part, item, compact, children }: { part?: Part; item?: Question; compact?: boolean; children?: ReactNode }) {
  const scored = item ?? part!;
  const label = [part?.title, item && `Question ${item.number}`].filter(Boolean).join(", ");
  const trailing = item?.excluded ? "Excluded" : points(scored);
  return (
    <View style={s.heading}>
      <Text
        variant={compact ? "cardTitle" : "section"}
        style={s.grow}
        accessibilityRole="header"
        accessibilityLabel={`${label}${item?.excluded ? ", excluded" : spoken(scored)}`}
      >
        {part?.title}
        {item && (part?.title ? <Text variant="label" tone="muted">{` /\u00a0Q${item.number}`}</Text> : `Q${item.number}`)}
      </Text>
      {!!trailing && (
        // Already spoken in the heading's label.
        <Text tone="muted" accessibilityElementsHidden importantForAccessibility="no">
          {trailing}
        </Text>
      )}
      {children}
    </View>
  );
}
export function Questions({ draft }: { draft: Draft }) {
  const d = draft.view!,
    { colors } = useTheme();
  const [part, setPart] = useState(0);
  const [positions, setPositions] = useState<Record<string, string | undefined>>({});
  const [flags, flag] = useState<string[]>([]);
  const [scans, setScans] = useState<Scans>({});
  const [screen, setScreen] = useState<"answer" | "navigator" | "review">("answer");
  const keyboard = useAndroidKeyboard();
  const scroll = useRef<import("react-native").ScrollViewInstance>(null);
  const p = d.parts[Math.min(part, d.parts.length - 1)]!,
    sequence = steps(d.parts),
    step = stepAt(sequence, p, positions[p.id])!,
    q = step.question,
    all = d.parts.flatMap(answerable),
    issues = review(d),
    total = tally(d);
  const top = () => scroll.current?.scrollTo({ y: 0, animated: false });
  const show = (target: Step) => {
    setPart(d.parts.indexOf(target.part));
    if (target.question) setPositions((current) => ({ ...current, [target.part.id]: target.question!.id }));
    setScreen("answer");
    top();
  };
  const jump = (target: Part, item?: Question) => show(stepAt(sequence, target, item?.id)!);
  const go = (item: Question) => jump(d.parts.find((p) => p.questions.includes(item))!, item);
  // Scanned pages belong to a part until the draft accepts a scan (including after Retry change). Adding text keeps them.
  const accepted = draft.acceptedScans[p.id] ?? 0;
  const epoch = String(accepted);
  const pages = scans[p.id]?.epoch === epoch ? scans[p.id]!.pages : [];
  const setPages = (update: (pages: string[]) => string[]) =>
    setScans((current) => {
      const saved = current[p.id]?.epoch === epoch ? current[p.id]!.pages : [];
      return { ...current, [p.id]: { pages: update(saved), epoch } };
    });
  const conflict = !draft.locked && draft.active && draft.doc ? all.find((q) => q.id === draft.conflicts[0]) : undefined;
  if (conflict)
    return (
      <ScrollView contentContainerStyle={s.body}>
        <Text variant="title">Which answer should we keep?</Text>
        <Text>Question {conflict.number}</Text>
        <Prompt draft={draft} text={conflict.prompt} />
        {[false, true].map((local) => (
          <View key={String(local)} style={s.block}>
            <Prompt draft={draft} text={response(conflict, local ? draft.local[conflict.id] : draft.doc!.answers[conflict.id])} />
            <Button label={local ? "Keep this device’s answer" : "Keep saved answer"} onPress={() => draft.resolve(local)} />
          </View>
        ))}
      </ScrollView>
    );
  const files = d.files.filter((f) => f.partId === p.id);
  const written = mode(p);
  const flagged = all.filter((q) => flags.includes(q.id));
  const offset = sequence.indexOf(step);
  const before = sequence[offset - 1],
    after = sequence[offset + 1];
  const grid = (a: Part) => (
    <View style={s.line}>
      {a.questions.map((item) => {
        const done = !item.excluded && answered(d, a, item.id),
          marked = flags.includes(item.id),
          selected = a === p && item === q;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled: item.excluded }}
            accessibilityLabel={`Question ${item.number}, ${item.excluded ? "excluded" : done ? "answered" : "unanswered"}${marked ? ", flagged" : ""}`}
            disabled={item.excluded}
            onPress={() => jump(a, item)}
            style={[s.number, { backgroundColor: done ? colors.primaryTint : colors.secondary, borderColor: selected ? colors.primary : "transparent" }]}
          >
            <Text tone={done ? "primary" : "default"} style={{ textDecorationLine: item.excluded ? "line-through" : "none" }}>
              {item.number}
              {marked ? " •" : ""}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
  // All questions: every part with its progress; question parts show their number grid.
  const navigator = d.parts.map((a) => (
    <View key={a.id} style={s.block}>
      <View style={s.between}>
        <Text variant="cardTitle" style={s.grow}>
          {a.title}
        </Text>
        <Text tone="muted">{partProgress(d, a)}</Text>
      </View>
      {mode(a) === "files" || !answerable(a).length ? (
        <Button variant="secondary" label={`Open ${a.title}`} onPress={() => jump(a)} />
      ) : (
        grid(a)
      )}
    </View>
  ));
  const value = q ? d.answers[q.id] : undefined;
  // Saved shows only for content: this answer, or an accepted file for a written part.
  const has = !!value?.trim() || (!!written && files.some((f) => f.state === "complete"));
  const status = draft.locked ? "Read only" : draft.failed ? "Save failed" : !has ? "" : draft.saving ? "Saving…" : draft.dirty ? "Pending" : "Saved";
  const confirm = () =>
    Alert.alert("Submit assignment?", draft.detail?.title, [
      { text: "Cancel", style: "cancel" },
      { text: "Submit", onPress: () => void draft.submit() },
    ]);
  return (
    <>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
        contentContainerStyle={[s.body, !!keyboard && { paddingBottom: 20 + keyboard }]}
      >
        <Text variant="title">{screen === "navigator" ? "All questions" : screen === "review" ? "Review assignment" : draft.detail?.title}</Text>
        <View style={s.between}>
          <Text tone="muted">
            {total.done} of {total.total} answered
          </Text>
          <Button
            label={screen === "answer" ? "All questions" : "Back to answer"}
            size="sm"
            variant="ghost"
            onPress={() => {
              setScreen(screen === "answer" ? "navigator" : "answer");
              scroll.current?.scrollTo({ y: 0 });
            }}
          />
        </View>
        {!!draft.error && (
          <Text tone="destructive" accessibilityRole="alert">
            {draft.error}
          </Text>
        )}
        {draft.uploading && <Text accessibilityLiveRegion="polite">Uploading {draft.uploading}…</Text>}
        {draft.canRetry && <Button label="Retry change" onPress={() => void draft.retry()} />}
        {draft.failed && !draft.locked && <Button label="Retry save" onPress={() => void draft.flush()} />}
        {screen !== "answer" ? (
          <>
            {screen === "navigator" && navigator}
            {screen === "review" && (
              <>
                {d.parts.map((a) => (
                  <Button key={a.id} label={`${a.title} · ${partProgress(d, a)}`} variant="secondary" onPress={() => jump(a)} />
                ))}
                {draft.detail?.dueAt && Date.parse(draft.detail.dueAt) < Date.now() && <Text>This submission will be late.</Text>}
                {issues.pending && <Text>Finish or remove pending uploads.</Text>}
                {issues.required.map((a) => (
                  <Text key={a.id}>
                    {a.title} needs {mode(a) === "files" || !answerable(a).length ? "a file" : "a file or a written answer"}.
                  </Text>
                ))}
              </>
            )}
            {!!issues.blank.length && (
              <Button variant="outline" label={`First unanswered · ${issues.blank.length} blank`} onPress={() => show(issues.blank[0]!)} />
            )}
            {!!flagged.length && <Button variant="outline" label={`First flagged · ${flagged.length}`} onPress={() => go(flagged[0]!)} />}
            {screen === "review" ? (
              <Button
                label="Submit assignment"
                disabled={!draft.editable || issues.pending || !!issues.required.length || draft.failed}
                loading={draft.working}
                onPress={confirm}
              />
            ) : (
              <Button label="Review assignment" onPress={() => setScreen("review")} />
            )}
          </>
        ) : (
          <>
            {written === "files" || !q ? (
              // One step shows every prompt of a files-mode part (or a part with nothing answerable); files answer the whole part.
              p.questions.length === 1 ? (
                <>
                  <Heading part={p} item={p.questions[0]} />
                  {!!p.instructions && <Prompt draft={draft} text={p.instructions} />}
                  {!p.questions[0]!.excluded && <Prompt draft={draft} text={p.questions[0]!.prompt} />}
                </>
              ) : (
                <>
                  <Heading part={p} />
                  {!!p.instructions && <Prompt draft={draft} text={p.instructions} />}
                  {p.questions.map((item) => (
                    <View key={item.id} style={s.block}>
                      <Heading item={item} compact />
                      {!item.excluded && <Prompt draft={draft} text={item.prompt} />}
                    </View>
                  ))}
                </>
              )
            ) : (
              <>
                <Heading part={p} item={q}>
                  <Button
                    size="sm"
                    variant="ghost"
                    label={flags.includes(q.id) ? "Unflag" : "Flag"}
                    accessibilityLabel={`${flags.includes(q.id) ? "Unflag" : "Flag"} question ${q.number}`}
                    onPress={() => flag(flags.includes(q.id) ? flags.filter((id) => id !== q.id) : [...flags, q.id])}
                  />
                </Heading>
                {!!p.instructions && <Prompt draft={draft} text={p.instructions} />}
                <Prompt draft={draft} text={q.prompt} />
                {!!q.choices.length && (
                  <View accessibilityRole="radiogroup" accessibilityLabel={`Question ${q.number} choices`} style={p.kind === "answer_sheet" ? s.line : s.block}>
                    {q.choices.map((c) => {
                      const chosen = value === c.id;
                      return (
                        <Pressable
                          key={c.id}
                          accessibilityRole="radio"
                          accessibilityLabel={c.label ? `${letter(c.position)}, ${c.label}` : letter(c.position)}
                          accessibilityState={{ checked: chosen, disabled: !draft.editable }}
                          disabled={!draft.editable}
                          onPress={() => draft.edit(q.id, c.id)}
                          style={[
                            s.choice,
                            c.label ? s.labeled : s.letterOnly,
                            { backgroundColor: chosen ? colors.primaryTint : colors.surface, borderColor: chosen ? colors.primary : colors.border },
                          ]}
                        >
                          <Text variant="bodyStrong" tone={chosen ? "primary" : "default"} style={c.label ? s.letter : undefined}>
                            {letter(c.position)}
                          </Text>
                          {!!c.label && (
                            <View style={s.grow}>
                              <Prompt draft={draft} text={c.label} />
                            </View>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                {written === "text" && (
                  <TextInput
                    multiline
                    accessibilityLabel={`Answer to question ${q.number}`}
                    style={[s.input, { color: colors.foreground, borderColor: colors.border }]}
                    editable={draft.editable}
                    maxLength={10000}
                    value={value ?? ""}
                    onChangeText={(next) => draft.edit(q.id, next)}
                  />
                )}
              </>
            )}
            {written && (
              <>
                {files.map((f) => (
                  <View key={f.id} style={s.file}>
                    <Text style={s.grow} numberOfLines={2}>
                      {f.name}
                      <Text tone="muted"> · {f.state === "complete" ? "Attached" : "Pending"}</Text>
                    </Text>
                    {f.state === "pending" && (
                      <Button
                        size="sm"
                        label="Finish upload"
                        accessibilityLabel={`Finish uploading ${f.name}`}
                        disabled={!draft.editable}
                        onPress={() => void draft.finish(f.id)}
                      />
                    )}
                    <Button
                      size="sm"
                      label="Remove"
                      accessibilityLabel={`Remove ${f.name}`}
                      variant="ghost"
                      disabled={!draft.editable}
                      onPress={() =>
                        Alert.alert("Remove file?", f.name, [
                          { text: "Cancel", style: "cancel" },
                          { text: "Remove", style: "destructive", onPress: () => void draft.remove(f.id) },
                        ])
                      }
                    />
                  </View>
                ))}
                {files.length >= 20 && <Text>20-file limit reached.</Text>}
                <WrittenCapture
                  key={p.id}
                  disabled={!draft.editable}
                  full={files.length >= 20}
                  onAttach={(file, source) => draft.attach(p, file, source)}
                  pages={pages}
                  onPages={setPages}
                  accepted={accepted + files.filter((f) => f.state === "complete").length}
                  onText={written === "files" && answerable(p).length ? () => void draft.switchMode(p.id, "text", false) : undefined}
                />
              </>
            )}
            <View style={s.between}>
              <Text accessibilityLiveRegion="polite" tone="muted">
                {status}
              </Text>
              {q && written !== "files" && !!value?.trim() && (
                <Button label="Clear answer" size="sm" variant="ghost" disabled={!draft.editable} onPress={() => draft.edit(q.id, null)} />
              )}
            </View>
          </>
        )}
      </ScrollView>
      {screen === "answer" && (
        <View style={[s.between, s.footer]}>
          <Button variant="ghost" label="Previous" disabled={!before} onPress={() => before && show(before)} />
          <Button
            label={!after ? "Review" : "Next"}
            onPress={() => {
              if (!after) {
                setScreen("review");
                scroll.current?.scrollTo({ y: 0 });
              } else show(after);
            }}
          />
        </View>
      )}
    </>
  );
}
const s = StyleSheet.create({
  body: { gap: 14, padding: 20 },
  block: { gap: 10 },
  line: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  between: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 4 },
  number: {
    width: "15%",
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 5,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  choice: { borderWidth: 1, borderRadius: 16, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, padding: 14 },
  labeled: { justifyContent: "flex-start" },
  letterOnly: { flexGrow: 1, flexBasis: 0, justifyContent: "center" },
  letter: { width: 20 },
  file: { flexDirection: "row", alignItems: "center", gap: 6 },
  input: { borderRadius: 14, borderWidth: 1, minHeight: 160, fontSize: 17, textAlignVertical: "top", padding: 12 },
  footer: { paddingVertical: 8, paddingHorizontal: 20 },
});
