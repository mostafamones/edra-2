import { AtIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Extension, mergeAttributes, type Editor, type JSONContent } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { exitSuggestion, Suggestion, type SuggestionProps } from "@tiptap/suggestion";
import Document from "@tiptap/extension-document";
import HardBreak from "@tiptap/extension-hard-break";
import Mention from "@tiptap/extension-mention";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { UndoRedo } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Command, CommandEmpty, CommandItem, CommandList } from "@/components/ui/command";
import { InputGroup, InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "cn";
import { CONCERN_BODY_MAX } from "../validation";
import { mentionToken, splitMentions } from "./body";
import { RecordSearch, type RecordKeys, type SearchProps } from "./record-search";

export type MentionChoice = { userId: string; name: string | null; avatarPath?: string | null; avatarUrl?: string };
const label = (choice: MentionChoice) => choice.name ?? "Staff";
export const MENTION_CHIP = "rounded-md bg-primary/15 px-1 py-px font-medium text-primary";

/** The plain-text body a message stores: mentions as `<@id>`, line breaks as `\n`. */
export const editorText = (editor: Editor) => editor.getText({ blockSeparator: "\n" });

/** Rebuilds editor content from a stored body, turning `<@id>` back into chips named from `people`. */
export function editorContent(text: string, people: MentionChoice[]): JSONContent {
  const content: JSONContent[] = [];
  text.split("\n").forEach((line, index) => {
    if (index) content.push({ type: "hardBreak" });
    for (const part of splitMentions(line, people)) {
      if (typeof part !== "string") content.push({ type: "mention", attrs: { id: part.userId, label: label(part) } });
      else if (part) content.push({ type: "text", text: part });
    }
  });
  return { type: "doc", content: [{ type: "paragraph", content }] };
}

type Suggest = { items: MentionChoice[]; command: (attrs: { id: string; label: string }) => void };

const recordPlugin = new PluginKey("concernRecord");
type RecordSuggestion = Pick<SuggestionProps, "query" | "range">;

type Latest = { recordSearch?: SearchProps; participants: MentionChoice[]; onChange: (value: string) => void; onMention: (choice: MentionChoice) => void; onBlur?: () => void; suggest: Suggest | null; active: number };
type Handles = {
  recordKeys: RefObject<RecordKeys | null>;
  setRecord: (value: RecordSuggestion | null) => void;
  latest: RefObject<Latest | null>;
  anchor: RefObject<{ getBoundingClientRect: () => DOMRect }>;
  setSuggest: (value: Suggest | null) => void;
  setActive: (value: number | ((index: number) => number)) => void;
  pick: (choice: MentionChoice) => void;
};

/** Plain-text editing with mention chips; the suggestion list is rendered by the component through `setSuggest`. */
function messageExtensions({ recordKeys, setRecord, latest, anchor, setSuggest, setActive, pick }: Handles) {
  return [Document, Paragraph, Text, HardBreak, UndoRedo,
    Mention.configure({
      deleteTriggerWithBackspace: true,
      renderText: ({ node }) => mentionToken(node.attrs.id),
      renderHTML: ({ node }) => ["span", mergeAttributes({ "data-type": "mention", class: MENTION_CHIP }), `@${node.attrs.label}`],
      suggestion: {
        items: ({ query }) => latest.current!.participants.filter((choice) => label(choice).toLowerCase().includes(query.toLowerCase())),
        render: () => {
          const show = (props: { items: MentionChoice[]; command: Suggest["command"]; clientRect?: (() => DOMRect | null) | null }) => {
            anchor.current = { getBoundingClientRect: () => props.clientRect?.() ?? new DOMRect() };
            setSuggest({ items: props.items, command: props.command });
          };
          return {
            onStart: (props) => { setActive(0); show(props); },
            onUpdate: (props) => { setActive(0); show(props); },
            onExit: () => setSuggest(null),
            onKeyDown: ({ event }) => {
              const { suggest: open, active: index } = latest.current!;
              if (!open) return false;
              if (event.key === "Escape") { setSuggest(null); return true; }
              if (!open.items.length) return false;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") { setActive((index + (event.key === "ArrowDown" ? 1 : open.items.length - 1)) % open.items.length); return true; }
              if (event.key === "Enter" || event.key === "Tab") { pick(open.items[Math.min(index, open.items.length - 1)]); return true; }
              return false;
            },
          };
        },
      },
    }),
    Extension.create({
      name: "recordSuggestion",
      priority: 110, // Handle selection before the editor's Enter-to-send shortcut.
      addProseMirrorPlugins() {
        return [Suggestion({
          editor: this.editor, pluginKey: recordPlugin, char: "#", allowSpaces: true, dismissOnOutsideClick: false,
          shouldShow: ({ query }) => !!latest.current?.recordSearch && query.length <= 100 && !/(^|\s)@/.test(query),
          render: () => {
            const show = ({ query, range, clientRect }: SuggestionProps) => {
              anchor.current = { getBoundingClientRect: () => clientRect?.() ?? new DOMRect() };
              setRecord({ query, range });
            };
            return {
              onStart: show, onUpdate: show, onExit: () => setRecord(null),
              onKeyDown: ({ event }) => {
                if (event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
                return recordKeys.current?.(event.key) ?? event.key === "Enter";
              },
            };
          },
        })];
      },
    }),
    Extension.create({
      name: "sendOnEnter",
      addKeyboardShortcuts: () => ({ Enter: ({ editor: current }) => { current.view.dom.closest("form")?.requestSubmit(); return true; } }),
    }),
  ];
}

/**
 * Rich chat box inside a form: mentions are chips, Enter submits the form, Shift+Enter breaks the
 * line, and typing `@` (or the @ button) opens the participant list at the caret. `children`
 * render inline beside the @ button (send, attach…). The value stays plain text.
 */
export function ConcernMessageInput({ id, label: ariaLabel, value, onChange, participants, onMention, onBlur, disabled, inputRef, children, header, error, className, avatarUrls, autoFocus, recordSearch }: {
  recordSearch?: SearchProps;
  id: string; label: string; value: string; onChange: (value: string) => void; participants: MentionChoice[];
  onMention: (choice: MentionChoice) => void; onBlur?: () => void; disabled?: boolean;
  inputRef?: RefObject<HTMLElement | null>; children?: ReactNode; header?: ReactNode; error?: string | null; className?: string; avatarUrls?: Record<string, string>;
  /** Focuses the end of the text whenever this turns true, once the editor exists. */
  autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [record, setRecord] = useState<RecordSuggestion | null>(null);
  const recordKeys = useRef<RecordKeys | null>(null);
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [active, setActive] = useState(0);
  // One pill row until the text wraps; previews do not change the input shape.
  const [grown, setGrown] = useState(!!value);
  const anchor = useRef({ getBoundingClientRect: () => new DOMRect() });
  const latest = useRef<Latest | null>(null);
  useLayoutEffect(() => { latest.current = { recordSearch, participants, onChange, onMention, onBlur, suggest, active }; });

  const pick = (choice: MentionChoice) => {
    latest.current?.suggest?.command({ id: choice.userId, label: label(choice) });
    latest.current?.onMention(choice);
  };

  const editor = useEditor({
    immediatelyRender: false,
    // Built once; the refs are only read inside editor callbacks, never while rendering.
    // eslint-disable-next-line react-hooks/refs
    extensions: messageExtensions({ recordKeys, setRecord, latest, anchor, setSuggest, setActive, pick }),
    content: editorContent(value, participants),
    editable: !disabled,
    editorProps: {
      attributes: { id, role: "textbox", "aria-label": ariaLabel, "aria-multiline": "true", "data-slot": "input-group-control",
        class: "max-h-40 min-h-11 w-full overflow-y-auto px-3 py-2.5 text-sm break-words whitespace-pre-wrap outline-none" },
      // Plain text only: pasted formatting would be lost on save anyway.
      transformPastedHTML: (html) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? "",
    },
    onUpdate: ({ editor: current }) => {
      const text = editorText(current);
      if (text.length > CONCERN_BODY_MAX) { current.commands.undo(); return; }
      latest.current?.onChange(text);
      if (text.includes("\n") || current.view.dom.scrollHeight > 48) setGrown(true);
    },
    onFocus: () => setFocused(true),
    onBlur: () => { setFocused(false); latest.current?.onBlur?.(); },
  });

  // The parent clears or replaces the text (after a send, or when editing starts).
  useEffect(() => {
    if (editor && value !== editorText(editor)) editor.commands.setContent(editorContent(value, latest.current?.participants ?? []), { emitUpdate: false });
  }, [editor, value]);
  useEffect(() => { editor?.setEditable(!disabled); }, [editor, disabled]);
  if (grown && !value) setGrown(false);
  const wide = grown;
  useEffect(() => { if (inputRef && editor) inputRef.current = editor.view.dom; }, [editor, inputRef]);
  useEffect(() => { if (autoFocus && editor) editor.commands.focus("end", { scrollIntoView: false }); }, [autoFocus, editor]);

  function startMention() {
    if (!editor) return;
    editor.commands.focus(editor.isFocused ? undefined : "end");
    const { from } = editor.state.selection;
    const before = editor.state.doc.textBetween(Math.max(0, from - 1), from, "\n", " ");
    editor.commands.insertContent({ type: "text", text: before && !/\s/.test(before) ? " @" : "@" });
  }

  const searching = !!(focused && record && recordSearch && editor);
  return <Popover open={!!(suggest || searching) && !disabled} onOpenChange={(next) => {
    if (next) return;
    if (searching) exitSuggestion(editor.view, recordPlugin);
    setSuggest(null);
  }}>
    <PopoverAnchor virtualRef={anchor} />
    {header}
    <InputGroup data-disabled={disabled || undefined} className={cn("h-auto has-[[data-slot=input-group-control]:focus-visible]:bg-muted", wide ? "rounded-xl" : "items-stretch rounded-xl", className)}>
      {error && <p role="alert" className="sr-only">{error}</p>}
      {/* The error briefly takes the text's place; the parent clears it. */}
      <EditorContent editor={editor} data-error={error || undefined} className={cn("relative min-w-0", error && "[&>.ProseMirror]:opacity-0 before:pointer-events-none before:absolute before:inset-x-0 before:top-1/2 before:-translate-y-1/2 before:truncate before:px-3 before:text-sm before:text-destructive before:content-[attr(data-error)]", wide ? "w-full [&>.ProseMirror]:pb-0.5" : "flex flex-1 [&>.ProseMirror]:flex [&>.ProseMirror]:flex-col [&>.ProseMirror]:justify-center")} />
      <InputGroupAddon align={wide ? "block-end" : "inline-end"} className={cn("justify-end gap-0.5", wide ? "pt-0" : "self-center py-0 pr-1.5 has-[>button]:mr-0")}>
        <Tooltip><TooltipTrigger asChild>
          <InputGroupButton size="icon-sm" aria-label="Mention participant" disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={startMention}><HugeiconsIcon icon={AtIcon} strokeWidth={1.5} aria-hidden="true" /></InputGroupButton>
        </TooltipTrigger><TooltipContent>Mention</TooltipContent></Tooltip>
        {children}
      </InputGroupAddon>
    </InputGroup>
    <PopoverContent side="top" align="start" className={searching ? "w-96 max-w-[calc(100vw-2rem)] p-0" : "w-56 p-1"} onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
      onInteractOutside={(event) => { if (searching || editor?.view.dom.contains(event.target as Node)) event.preventDefault(); }}>
      {searching ? <RecordSearch {...recordSearch} inline={{ query: record.query, keys: recordKeys }} onPick={item => {
        const { from, to } = record.range;
        if (editor.state.selection.from !== to || editor.state.doc.textBetween(from, to) !== `#${record.query}`) return;
        editor.chain().focus().deleteRange(record.range).run();
        recordSearch.onPick(item);
      }} /> : <Command shouldFilter={false} value={suggest?.items[active]?.userId ?? ""} label="Participants">
        <CommandList><CommandEmpty>No matching participants</CommandEmpty>
          {suggest?.items.map((choice) => <CommandItem key={choice.userId} value={choice.userId} className="gap-2 px-1.5 py-1" onMouseDown={(event) => event.preventDefault()} onSelect={() => pick(choice)}>
            <Avatar size="sm" aria-hidden="true" className="after:border-0"><AvatarImage src={choice.avatarUrl ?? avatarUrls?.[choice.avatarPath ?? ""]} alt="" /><AvatarFallback className="text-[10px]">{label(choice).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</AvatarFallback></Avatar>
            <span className="min-w-0 flex-1 truncate" dir="auto">{label(choice)}</span>
          </CommandItem>)}
        </CommandList>
      </Command>}
    </PopoverContent>
  </Popover>;
}

export function mentionIds(body: string, selected: MentionChoice[]) {
  return selected.filter((participant) => body.includes(mentionToken(participant.userId))).map((participant) => participant.userId);
}
