import { useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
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
const points = (q: Question) => (q.points != null ? ` · ${Number(q.points)} ${Number(q.points) === 1 ? "pt" : "pts"}` : "");
export function Questions({ draft }: { draft: Draft }) {
  const d = draft.view!,
    { colors } = useTheme();
  const [part, setPart] = useState(0);
  const [positions, setPositions] = useState<Record<string, string | undefined>>({});
  const [flags, flag] = useState<string[]>([]);
  const [scans, setScans] = useState<Scans>({});
  const [screen, setScreen] = useState<"answer" | "navigator" | "review">("answer");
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
  // Scanned pages belong to a part until the draft accepts a scan or switches the part's mode (including after Retry change).
  const accepted = draft.acceptedScans[p.id] ?? 0;
  const epoch = `${accepted}:${draft.modeChanges[p.id] ?? 0}`;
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
  const toggle = (next: "files" | "text") => {
    if (next === written) return;
    const discard = !!files.length || p.questions.some((q) => d.answers[q.id]?.trim());
    const change = () => void draft.switchMode(p.id, next, discard);
    if (!discard && !pages.length) change();
    else
      Alert.alert(next === "files" ? "Delete typed answers?" : "Remove attached files?", p.title, [
        { text: "Cancel", style: "cancel" },
        { text: "Switch", style: "destructive", onPress: change },
      ]);
  };
  const navigation = (
    <>
      <View style={s.line}>
        {d.parts.map((a, i) => (
          <Button
            key={a.id}
            size="sm"
            label={`Part ${i + 1}`}
            accessibilityLabel={`Part ${i + 1}, ${a.title}, ${partProgress(d, a)}`}
            style={{ flexGrow: 1 }}
            variant={p === a ? "primary" : "secondary"}
            onPress={() => {
              setPart(i);
              top();
            }}
          />
        ))}
      </View>
      <View style={s.between}>
        <Text variant="cardTitle">{p.title}</Text>
        <Text tone="muted">{partProgress(d, p)}</Text>
      </View>
      {written !== "files" && (screen === "navigator" || p.kind === "answer_sheet") && (
        <View style={s.line}>
          {p.questions.map((item) => {
            const done = !item.excluded && answered(d, p, item.id),
              marked = flags.includes(item.id),
              selected = item === q;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: item.excluded }}
                accessibilityLabel={`Question ${item.number}, ${item.excluded ? "excluded" : done ? "answered" : "unanswered"}${marked ? ", flagged" : ""}`}
                disabled={item.excluded}
                onPress={() => jump(p, item)}
                style={[
                  s.number,
                  { backgroundColor: done ? colors.primaryTint : colors.secondary, borderColor: selected ? colors.primary : "transparent" },
                ]}
              >
                <Text tone={done ? "primary" : "default"} style={{ textDecorationLine: item.excluded ? "line-through" : "none" }}>
                  {item.number}
                  {marked ? " •" : ""}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </>
  );
  const confirm = () =>
    Alert.alert("Submit assignment?", draft.detail?.title, [
      { text: "Cancel", style: "cancel" },
      { text: "Submit", onPress: () => void draft.submit() },
    ]);
  return (
    <>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={s.body}>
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
        {screen !== "review" && navigation}
        {screen !== "answer" ? (
          <>
            {screen === "review" && (
              <>
                {d.parts.map((a) => (
                  <Button key={a.id} label={`${a.title} · ${partProgress(d, a)}`} variant="secondary" onPress={() => jump(a)} />
                ))}
                {draft.detail?.dueAt && Date.parse(draft.detail.dueAt) < Date.now() && <Text>This submission will be late.</Text>}
                {issues.pending && <Text>Finish or remove pending uploads.</Text>}
                {issues.required.map((a) => (
                  <Text key={a.id}>
                    {a.title} needs {mode(a) === "files" || !answerable(a).length ? "a file" : "a written answer"}.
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
            {!!p.instructions && <Prompt draft={draft} text={p.instructions} />}
            {written === "files" ? (
              // One files-mode step shows every prompt together; the files answer the whole part.
              p.questions.map((item) => (
                <View key={item.id} style={s.block}>
                  <Text variant="section">
                    Question {item.number}
                    {item.excluded ? " · Excluded" : points(item)}
                  </Text>
                  {!item.excluded && <Prompt draft={draft} text={item.prompt} />}
                </View>
              ))
            ) : q ? (
              <>
                <View style={s.between}>
                  <Text variant="section">
                    Question {q.number}
                    {points(q)}
                  </Text>
                  <Button
                    size="sm"
                    variant="ghost"
                    label={flags.includes(q.id) ? "Unflag" : "Flag"}
                    onPress={() => flag(flags.includes(q.id) ? flags.filter((id) => id !== q.id) : [...flags, q.id])}
                  />
                </View>
                <Prompt draft={draft} text={q.prompt} />
                <View style={p.kind === "answer_sheet" ? s.line : s.block}>
                  {q.choices.map((c) => {
                    const chosen = d.answers[q.id] === c.id;
                    return (
                      <View
                        key={c.id}
                        style={[
                          s.choice,
                          {
                            backgroundColor: chosen ? colors.primaryTint : colors.surface,
                            borderColor: chosen ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Pressable
                          accessibilityRole="radio"
                          accessibilityState={{ checked: chosen, disabled: !draft.editable }}
                          disabled={!draft.editable}
                          onPress={() => draft.edit(q.id, c.id)}
                          style={s.option}
                        >
                          <Text variant="bodyStrong" tone={chosen ? "primary" : "default"}>
                            {letter(c.position)}
                          </Text>
                          {!!c.label && <Prompt draft={draft} text={c.label} />}
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : (
              p.questions.map((item) => (
                <Text key={item.id} variant="section">
                  Question {item.number} · Excluded
                </Text>
              ))
            )}
            {written && (
              <>
                <View style={s.line}>
                  {(["files", "text"] as const)
                    .filter((m) => m === written || m === "files" || answerable(p).length > 0)
                    .map((m) => (
                      <Button
                        key={m}
                        disabled={!draft.editable || files.some((f) => f.state === "pending")}
                        variant={m === written ? "primary" : "secondary"}
                        label={m === "files" ? "Upload files" : "Text"}
                        onPress={() => toggle(m)}
                      />
                    ))}
                </View>
                {written === "text" ? (
                  q && (
                    <TextInput
                      multiline
                      accessibilityLabel={`Answer to question ${q.number}`}
                      style={[s.input, { color: colors.foreground, borderColor: colors.border }]}
                      editable={draft.editable}
                      maxLength={10000}
                      value={d.answers[q.id] ?? ""}
                      onChangeText={(value) => draft.edit(q.id, value)}
                    />
                  )
                ) : (
                  <>
                    {files.map((f) => (
                      <View key={f.id} style={s.block}>
                        <Text>
                          {f.name} · {f.state === "complete" ? "Attached" : "Pending"}
                        </Text>
                        <View style={s.line}>
                          {f.state === "pending" && (
                            <Button label="Finish upload" disabled={!draft.editable} onPress={() => void draft.finish(f.id)} />
                          )}
                          <Button
                            label="Remove"
                            variant="outline"
                            disabled={!draft.editable}
                            onPress={() =>
                              Alert.alert("Remove file?", f.name, [
                                { text: "Cancel", style: "cancel" },
                                { text: "Remove", style: "destructive", onPress: () => void draft.remove(f.id) },
                              ])
                            }
                          />
                        </View>
                      </View>
                    ))}
                    {files.length >= 20 && <Text>20-file limit reached.</Text>}
                    <WrittenCapture
                      key={p.id}
                      disabled={!draft.editable || files.length >= 20}
                      onAttach={(file, source) => draft.attach(p, file, source)}
                      pages={pages}
                      onPages={setPages}
                      accepted={accepted + files.filter((f) => f.state === "complete").length}
                    />
                  </>
                )}
              </>
            )}
            <View style={s.between}>
              <Text accessibilityLiveRegion="polite" tone="muted">
                {draft.locked ? "Read only" : draft.failed ? "Save failed" : draft.saving ? "Saving…" : draft.dirty ? "Pending" : "Saved"}
              </Text>
              {q && written !== "files" && !!d.answers[q.id] && (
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
  choice: { borderWidth: 1, borderRadius: 16, flexGrow: 1 },
  option: { flexDirection: "row", padding: 14, justifyContent: "center", gap: 10, alignItems: "center", minHeight: 50 },
  input: { borderRadius: 14, borderWidth: 1, minHeight: 160, fontSize: 17, textAlignVertical: "top", padding: 12 },
  footer: { paddingVertical: 8, paddingHorizontal: 20 },
});
