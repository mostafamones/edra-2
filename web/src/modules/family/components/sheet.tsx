import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon, TickDouble02Icon } from "@hugeicons/core-free-icons";

import { cardVariant } from "@/components/shared/card-variant";
import { Segmented } from "@/components/shared/segmented";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FloatingSheet, FloatingSheetContent, FloatingSheetFooter, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";

import type { MessageLanguage } from "../library";
import { FilledBody } from "./template-body";

export type PreviewMessage = { label: string; body: string; parameters: string[] | Record<string, string>; dir: "rtl" | "ltr" | "auto" };
export type WordingItem = {
  value: string; title: string; badge?: string;
  /** The messages this choice sends, in a preview language. */
  messages: (language: MessageLanguage) => PreviewMessage[];
};

const LANGUAGES = [{ value: "en" as const, label: "English" }, { value: "ar" as const, label: "العربية" }];

/**
 * Choosing a wording (or an account template): the choices in a segmented control and the messages the selected one sends,
 * filled with sample data as parents read them. Edra's library also previews in either language.
 */
export function WordingSheet({ open, onOpenChange, title, value, items, language, languages, saving, readOnly, empty, onSave }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  title: string; value: string; items: WordingItem[]; language: MessageLanguage; languages: boolean;
  saving: boolean; readOnly: boolean; empty: string; onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value || items[0]?.value || "");
  const [preview, setPreview] = useState(language);
  // Each opening starts on the saved choice and the message language.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setDraft(value || items[0]?.value || ""); setPreview(language); }
  }
  const selected = items.find(item => item.value === draft);
  const changed = !readOnly && !!draft && draft !== value;

  return (
    <FloatingSheet open={open} onOpenChange={next => { if (!saving) onOpenChange(next); }}>
      <FloatingSheetContent aria-describedby={undefined} className="w-xl max-w-[calc(100vw-1rem)] gap-0">
        <FloatingSheetHeader className="shrink-0 px-5 pt-5 pb-4 pe-14">
          <FloatingSheetTitle>{title}</FloatingSheetTitle>
        </FloatingSheetHeader>
        {items.length ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5">
            <Segmented label={title} value={draft} onChange={setDraft} fill options={items.map(item => ({ value: item.value, label: item.title }))} />
            {selected?.badge && <Badge variant="outline">{selected.badge}</Badge>}
            <Card className={cn("gap-3 px-4", cardVariant("border"))}>
              {languages && (
                <div className="flex justify-end">
                  <Segmented label="Preview language" value={preview} onChange={setPreview} options={LANGUAGES} />
                </div>
              )}
              {selected?.messages(preview).map(message => (
                <figure key={message.label} className="flex flex-col gap-1">
                  <figcaption className="px-0.5 text-xs text-muted-foreground">{message.label}</figcaption>
                  <div className="w-fit max-w-[92%] rounded-2xl rounded-ss-sm bg-muted px-3.5 pt-2.5 pb-1.5 rtl:rounded-ss-2xl rtl:rounded-se-sm">
                    <FilledBody body={message.body} parameters={message.parameters} dir={message.dir} />
                    <span className="mt-1 flex items-center justify-end gap-1 text-[0.6875rem] text-muted-foreground">
                      3:00 PM<HugeiconsIcon icon={TickDouble02Icon} strokeWidth={1.5} className="size-3.5 text-primary" aria-hidden="true" />
                    </span>
                  </div>
                </figure>
              ))}
            </Card>
          </div>
        ) : <p className="m-auto px-5 text-center text-sm text-muted-foreground">{empty}</p>}
        <FloatingSheetFooter className="shrink-0 flex-row justify-end border-t px-5 py-3.5">
          {readOnly || !items.length ? <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button> : (
            <>
              <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="button" disabled={saving || !changed} onClick={() => onSave(draft)}>
                {saving && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
                {changed ? `Use ${selected?.title ?? "template"}` : "In use"}
              </Button>
            </>
          )}
        </FloatingSheetFooter>
      </FloatingSheetContent>
    </FloatingSheet>
  );
}
