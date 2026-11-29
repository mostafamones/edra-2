import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";

import { ActionBar, ActionBarSeparator } from "@/components/ui/action-bar";
import { Button } from "@/components/ui/button";

type Props = {
  pending: boolean;
  onDiscard: () => void;
  /** Omit inside a form: Save then submits it. */
  onSave?: () => void;
  saveDisabled?: boolean;
  discardDisabled?: boolean;
  error?: string | null;
};

/** Unsaved-changes bar pinned to the viewport bottom like the students bulk bar, so the page never grows a row. */
export function UnsavedBar({ pending, onDiscard, onSave, saveDisabled, discardDisabled, error }: Props) {
  return (
    <ActionBar aria-label="Unsaved changes">
      {error ? <span role="alert" className="px-2 text-destructive">{error}</span> : <span className="px-2 font-medium">Unsaved changes</span>}
      <ActionBarSeparator />
      <Button type="button" variant="ghost" size="sm" disabled={pending || discardDisabled} onClick={onDiscard}>Discard</Button>
      <Button type={onSave ? "button" : "submit"} size="sm" disabled={pending || saveDisabled} onClick={onSave}>
        {pending && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
        Save
      </Button>
    </ActionBar>
  );
}
