import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { Button, Hairline, Icon, Text, useTheme } from "../../design/index.ts";
import type { ExamPartKind } from "../../api/exams.ts";
import { Prompt, type ImageSource } from "../work/QuestionImage.tsx";
import { useAndroidKeyboard } from "../work/Questions.tsx";

type Question = {
  kind: ExamPartKind;
  id: string;
  number: number;
  prompt: string;
  excluded: boolean;
  choices: readonly { id: string; label: string }[];
  points?: string | null;
};
type Part = { id: string; title: string; instructions: string; questions: readonly Question[] };
type Solution = { correctChoiceId: string | null; modelAnswer: string; paper: boolean };
type Props = {
  parts: readonly Part[];
  flagged?: ReadonlySet<string>;
  lastByPart?: Readonly<Record<string, string>>;
  toggleFlag?: (id: string) => void;
  issue?: (id: string) => string | null;
  current: string | null;
  go: (id: string) => void;
  images: ImageSource;
  value: (id: string) => string | null;
  files: (id: string) => ReactNode;
  hasFiles: (id: string) => boolean;
  solution?: (id: string) => Solution;
  edit?: (id: string, value: string | null) => void;
  status?: string;
  submit?: () => void;
  reviewStatus?: ReactNode;
  done: () => void;
  header: ReactNode;
  details?: ReactNode;
  notes?: ReactNode;
  back: { current: () => void };
};

const letter = (index: number) => String.fromCharCode(65 + index);
export function ExamQuestions(props: Props) {
  const { colors } = useTheme();
  const keyboard = useAndroidKeyboard();
  const [screen, setScreen] = useState<"question" | "navigator" | "review">("question");
  const positions = useRef(new Map<string, string>());
  const scroll = useRef<ScrollViewInstance>(null);
  const questions = props.parts.flatMap((part) => part.questions).filter((item) => !item.excluded);
  const index = props.solution && !props.current ? 0 : questions.findIndex((item) => item.id === props.current);
  const question = questions[index];
  const part = question && props.parts.find((group) => group.questions.includes(question));
  const answered = (item: Question) => !!props.value(item.id)?.trim() || props.hasFiles(item.id) || !!props.solution?.(item.id).paper;
  const missing = questions.filter((item) => !answered(item));
  const blankLabel = (item: Question) => props.solution && item.kind === "written_work" ? "No typed answer" : "Unanswered";
  const flagged = questions.filter((item) => props.flagged?.has(item.id));
  const selected = question && props.value(question.id);
  const solution = question && props.solution?.(question.id);
  const Choice = solution ? View : Pressable;
  const reviewing = screen === "review";
  const showList = screen !== "question" || !question || !part;
  function lastIn(group: Part) {
    const last = props.lastByPart?.[group.id] ?? positions.current.get(group.id);
    return group.questions.find((item) => !item.excluded && item.id === last) ?? group.questions.find((item) => !item.excluded);
  }
  function show(id: string) {
    props.go(id);
    setScreen("question");
  }
  useEffect(() => {
    Keyboard.dismiss();
    scroll.current?.scrollTo({ y: 0, animated: false });
    if (question && part) positions.current.set(part.id, question.id);
  }, [screen, question?.id, part?.id]);
  useEffect(() => {
    props.back.current = showList && question ? () => setScreen("question") : props.done;
  });
  function confirm() {
    const submit = props.submit;
    if (!submit) return;
    Alert.alert("Submit exam?", `${missing.length} unanswered. You can’t change your answers after submitting.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Submit", onPress: submit },
    ]);
  }
  return (
    <>
      {props.header}
      <ScrollView
        ref={scroll}
        contentContainerStyle={[styles.body, !!keyboard && { paddingBottom: 20 + keyboard }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {props.details}
        {showList ? (
          <>
            <Text variant="section">{reviewing ? "Review answers" : "Questions"}</Text>
            {!props.solution && (
              <View style={styles.row}>
                {!!missing.length && (
                  <Button variant="outline" label={`First unanswered · ${missing.length}`} onPress={() => show(missing[0]!.id)} />
                )}
                {!!flagged.length && (
                  <Button variant="outline" label={`First flagged · ${flagged.length}`} onPress={() => show(flagged[0]!.id)} />
                )}
              </View>
            )}
            {props.parts.map((group) => {
              return (
                <View key={group.id} style={styles.block}>
                  <View style={styles.row}>
                    <Text variant="cardTitle" tone={group === part ? "primary" : "default"}>
                      {group.title}
                      {group === part ? " · Current" : ""}
                    </Text>
                  </View>
                  {group.questions.map((item) => {
                    const value = props.value(item.id);
                    const choice = item.choices.findIndex((option) => option.id === value);
                    const response = choice >= 0 ? letter(choice) : [value?.trim(), props.hasFiles(item.id) ? "Files" : null].filter(Boolean).join(" · ");
                    const state = item.excluded ? "Excluded" : !answered(item) ? blankLabel(item) : reviewing ? response : "Answered";
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        disabled={item.excluded}
                        accessibilityState={{ disabled: item.excluded, selected: question === item }}
                        onPress={() => show(item.id)}
                        style={[
                          styles.choice,
                          { borderColor: question === item ? colors.primary : colors.border, backgroundColor: colors.surface },
                        ]}
                      >
                        <Text variant="bodyStrong">Q{item.number}</Text>
                        <Text numberOfLines={2} style={styles.grow} tone={item.excluded || !answered(item) ? "muted" : "primary"}>
                          {state}
                        </Text>
                        {!item.excluded && !!props.issue?.(item.id) && (
                          <Text tone="destructive" variant="label">
                            {props.issue(item.id)}
                          </Text>
                        )}
                        {!item.excluded && props.flagged?.has(item.id) && (
                          <View style={styles.flaggedBadge}>
                            <Icon name="bookmark-02" size={14} color={colors.status.warning.foreground} />
                            <Text variant="label" style={{ color: colors.status.warning.foreground }}>
                              Flagged
                            </Text>
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
            {!props.solution &&
              (reviewing ? (
                <>
                  {props.reviewStatus}
                  <View style={styles.reviewActions}>
                    {question ? (
                      <Button variant="secondary" label="Back" onPress={() => setScreen("question")} />
                    ) : null}
                    <Button label="Submit exam" disabled={!props.submit} onPress={confirm} />
                  </View>
                </>
              ) : (
                <Button label="Review answers" onPress={() => setScreen("review")} />
              ))}
          </>
        ) : (
          <>
            {props.parts.length > 1 && (
              <View style={styles.tabs} accessibilityRole="tablist">
                {props.parts.map((group, position) => {
                  const last = lastIn(group);
                  return (
                    <Pressable
                      key={group.id}
                      accessibilityRole="tab"
                      accessibilityLabel={`Part ${position + 1}, ${group.title}`}
                      accessibilityState={{ selected: group === part, disabled: !last }}
                      disabled={!last}
                      onPress={() => last && show(last.id)}
                      style={[styles.tab, { backgroundColor: group === part ? colors.primaryTint : colors.secondary }]}
                    >
                      <Text variant="label" tone={group === part ? "primary" : "muted"}>
                        Part {position + 1}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            <View style={styles.row}>
              <Text variant="section" style={styles.grow} accessibilityLabel={`${part.title}, question ${question.number}`}>
                {part.title}
                <Text variant="label" tone="muted">{` /\u00a0Q${question.number}`}</Text>
              </Text>
              {!solution && question.points != null && (
                <Text tone="muted">
                  {Number(question.points)} {Number(question.points) === 1 ? "pt" : "pts"}
                </Text>
              )}
              {!solution && (
                <Pressable
                  onPress={() => props.toggleFlag?.(question.id)}
                  accessibilityRole="button"
                  accessibilityLabel={props.flagged?.has(question.id) ? "Remove bookmark" : "Bookmark question"}
                  accessibilityState={{ selected: Boolean(props.flagged?.has(question.id)) }}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.flagButton,
                    {
                      backgroundColor: props.flagged?.has(question.id) ? colors.status.warning.background : colors.surfaceMuted,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Icon
                    name="bookmark-02"
                    size={18}
                    color={props.flagged?.has(question.id) ? colors.status.warning.foreground : colors.mutedForeground}
                  />
                </Pressable>
              )}
            </View>
            {part.questions.length > 1 && (
              <View style={styles.tabs}>
                {part.questions.map((item) => {
                  const done = !item.excluded && answered(item);
                  const marked = props.flagged?.has(item.id);
                  const key = !item.excluded && props.solution?.(item.id).correctChoiceId;
                  const correct = key && done ? props.value(item.id) === key : null;
                  const label = item.excluded
                    ? "excluded"
                    : !done
                      ? blankLabel(item).toLowerCase()
                      : correct == null
                        ? "answered"
                        : correct
                          ? "correct"
                          : "incorrect";
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      disabled={item.excluded}
                      onPress={() => show(item.id)}
                      accessibilityLabel={`Question ${item.number}, ${label}${marked ? ", flagged" : ""}`}
                      accessibilityState={{ selected: item === question, disabled: item.excluded }}
                      style={[
                        styles.number,
                        {
                          backgroundColor: correct === false ? colors.status.danger.background : done ? colors.primaryTint : colors.secondary,
                          borderColor: item === question ? colors.primary : "transparent",
                        },
                      ]}
                    >
                      <Text
                        tone={correct === false ? "destructive" : done ? "primary" : "muted"}
                        style={{ textDecorationLine: item.excluded ? "line-through" : "none" }}
                      >
                        {item.number}
                      </Text>
                      {marked && (
                        <View style={styles.bookmarkMark} pointerEvents="none">
                          <Icon name="bookmark-02" size={12} color={colors.status.warning.foreground} />
                        </View>
                      )}
                      {correct != null && (
                        <Icon name={correct ? "tick-02" : "cancel-01"} size={14} color={correct ? colors.primary : colors.destructive} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            )}
            {!!part.instructions && <Prompt draft={props.images} text={part.instructions} />}
            <Prompt draft={props.images} text={question.prompt} />
            {!!question.choices.length && (
              <View style={styles.block} accessibilityRole={solution ? undefined : "radiogroup"}>
                {question.choices.map((choice, position) => {
                  const chosen = choice.id === selected;
                  const correct = choice.id === solution?.correctChoiceId;
                  const highlight = solution ? correct : chosen;
                  return (
                    <Choice
                      key={choice.id}
                      {...(!solution && {
                        accessibilityRole: "radio" as const,
                        accessibilityState: { checked: chosen, disabled: !props.edit },
                        accessibilityLabel: `${letter(position)}, ${choice.label.replace(/\{\{image:[^}]+\}\}/g, "Image")}`,
                        disabled: !props.edit,
                        onPress: () => props.edit?.(question.id, choice.id),
                      })}
                      style={[
                        styles.choice,
                        {
                          borderColor: highlight ? colors.primary : solution && chosen ? colors.destructive : colors.border,
                          backgroundColor: highlight
                            ? colors.primaryTint
                            : solution && chosen
                              ? colors.status.danger.background
                              : colors.surface,
                        },
                      ]}
                    >
                      <Text variant="bodyStrong" tone={highlight ? "primary" : "default"}>
                        {letter(position)}
                      </Text>
                      <View style={styles.grow}>
                        <Prompt draft={props.images} text={choice.label} />
                        {solution && (correct || chosen) && (
                          <Text variant="label" tone={correct ? "primary" : "destructive"}>
                            {correct ? (chosen ? "Your answer · Correct" : "Correct answer") : "Your answer · Incorrect"}
                          </Text>
                        )}
                      </View>
                      {!solution && chosen && (
                        <Icon name="tick-02" size={18} color={colors.primary} />
                      )}
                    </Choice>
                  );
                })}
              </View>
            )}
            {solution ? (
              <>
                {solution.paper ? (
                  <Text>Answered on paper</Text>
                ) : !selected?.trim() && !props.hasFiles(question.id) ? (
                  <Text>{blankLabel(question)}</Text>
                ) : (
                  !question.choices.length && !!selected && <Text>{selected}</Text>
                )}
                {props.files(question.id)}
                {!!solution.modelAnswer && (
                  <>
                    <Text variant="cardTitle">Model answer</Text>
                    <Prompt draft={props.images} text={solution.modelAnswer} />
                  </>
                )}
                {props.notes}
              </>
            ) : (
              <>
                {!question.choices.length && (
                  <>
                    <TextInput
                      key={question.id}
                      accessibilityLabel={`Answer to question ${question.number}`}
                      multiline
                      maxLength={10000}
                      editable={!!props.edit}
                      style={[styles.input, { color: colors.foreground, borderColor: colors.border }]}
                      value={selected ?? ""}
                      onChangeText={(value) => props.edit?.(question.id, value || null)}
                    />
                    {props.files(question.id)}
                  </>
                )}
                <View style={styles.row}>
                  <Text accessibilityLiveRegion="polite" tone="muted">
                    {props.status === "Saved" && !selected?.trim() ? "" : props.status}
                  </Text>
                  {!!selected?.trim() && (
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Clear answer"
                      disabled={!props.edit}
                      onPress={() => props.edit?.(question.id, null)}
                    />
                  )}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
      {!showList && (
        <>
          <Hairline />
          <View style={[styles.row, styles.footer]}>
            <Button variant="secondary" label="Previous" disabled={!index} onPress={() => show(questions[index - 1]!.id)} />
            <Button
              label={questions[index + 1] ? "Next" : props.solution ? "Done" : "Review"}
              onPress={() => (questions[index + 1] ? show(questions[index + 1]!.id) : props.solution ? props.done() : setScreen("review"))}
            />
          </View>
        </>
      )}
    </>
  );
}
const styles = StyleSheet.create({
  body: { padding: 20, gap: 14 },
  block: { gap: 10 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tab: { flexGrow: 1, minHeight: 44, paddingHorizontal: 12, justifyContent: "center", alignItems: "center", borderRadius: 10 },
  number: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 2,
  },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  reviewActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 4 },
  flagButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  flaggedBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  bookmarkMark: { position: "absolute", top: 3, right: 3 },
  grow: { flex: 1 },
  choice: { flexDirection: "row", alignItems: "center", minHeight: 50, gap: 12, padding: 14, borderRadius: 16, borderWidth: 1 },
  input: { borderWidth: 1, borderRadius: 14, padding: 12, minHeight: 160, textAlignVertical: "top", fontSize: 17 },
  footer: { paddingVertical: 8, paddingHorizontal: 20 },
});
