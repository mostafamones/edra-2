import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

export type Hint = { keys: string; label: string; onClick: () => void };

/** Keyboard hints along the menu's foot; each also works as a button. */
export function Hints({ items, disabled = false }: { items: Hint[]; disabled?: boolean }) {
  return <div className="flex flex-wrap items-center justify-end gap-1 px-2 py-1.5">
    {items.map(item => <Button key={item.label} type="button" variant="ghost" size="xs" disabled={disabled} onClick={item.onClick}
      // Keep focus in the menu's input so the keyboard flow continues after a click.
      onMouseDown={event => event.preventDefault()} className="h-7 gap-1.5 pl-1 font-normal text-muted-foreground">
      <Kbd>{item.keys}</Kbd>{item.label}
    </Button>)}
  </div>;
}
