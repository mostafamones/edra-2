import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FloatingSheet, FloatingSheetClose, FloatingSheetContent, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export type SheetTabItem<T extends string> = { value: T; label: ReactNode; count?: number; disabled?: boolean };

type Props<T extends string> = {
  /** The dialog's accessible name; the tabs are its visible title. */
  title: string;
  tabs: SheetTabItem<T>[];
  tab: T;
  onTabChange: (tab: T) => void;
  open?: boolean;
  /** Domains guard closing here (unsaved drafts, pending saves). */
  onOpenChange: (open: boolean) => void;
  /**
   * Receives focus back on close, for example when the element that opened the sheet (a menu item) is gone; null leaves
   * focus where it is. Omit to return focus to the element that was focused when the sheet opened, such as a table row.
   */
  opener?: HTMLElement | null;
  /** Header content before Close, such as a save status. */
  status?: ReactNode;
  closeDisabled?: boolean;
  className?: string;
  contentProps?: Omit<ComponentProps<typeof FloatingSheetContent>, "className" | "children" | "showCloseButton">;
  /** `TabbedSheetPanel`s, plus any footer. */
  children: ReactNode;
};

const Slide = createContext("");

/** The floating sheet whose line tabs are its title, shared by every entity's compact sheet. Domains supply panels, data, permissions and save guards. */
export function TabbedSheet<T extends string>({ title, tabs, tab, onTabChange, open = true, onOpenChange, opener, status, closeDisabled, className, contentProps, children }: Props<T>) {
  // A tab enters from the side it sits on, relative to the one being left, however the tab changed.
  const [previous, setPrevious] = useState(tab);
  const [slide, setSlide] = useState("");
  if (previous !== tab) {
    const order = tabs.map(item => item.value);
    setSlide(order.indexOf(tab) > order.indexOf(previous) ? "data-[state=active]:slide-in-from-right-8" : "data-[state=active]:slide-in-from-left-8");
    setPrevious(tab);
  }
  // A sheet opened from code has no dialog trigger to return to, so remember what was focused as it opens.
  const [wasOpen, setWasOpen] = useState(false);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open && typeof document !== "undefined") {
      const active = document.activeElement;
      setFocused(active instanceof HTMLElement && active !== document.body ? active : null);
    }
  }
  const returnTo = opener === undefined ? focused : opener;
  return (
    <FloatingSheet open={open} onOpenChange={onOpenChange}>
      <FloatingSheetContent
        aria-describedby={undefined}
        {...contentProps}
        className={cn("w-xl gap-0", className)}
        showCloseButton={false}
        onCloseAutoFocus={event => {
          contentProps?.onCloseAutoFocus?.(event);
          if (opener === undefined && !focused?.isConnected) return;
          event.preventDefault();
          if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
        }}
      >
        <Tabs value={tab} onValueChange={value => onTabChange(value as T)} className="min-h-0 flex-1 gap-0">
          <FloatingSheetHeader className="shrink-0 flex-row items-center justify-between gap-3 border-b px-6 pt-3 pb-0">
            <FloatingSheetTitle className="sr-only">{title}</FloatingSheetTitle>
            {/* Line tabs whose active underline sits on the header's bottom border. On narrow screens they scroll
                sideways instead of pushing Close out of the sheet. Padding, offset by negative margins, keeps the focus
                ring and the underline inside the scroll area. */}
            <TabsList variant="line" className="-mx-1 -mt-1 -mb-0.5 h-auto min-w-0 justify-start gap-5 overflow-x-auto overflow-y-hidden p-0 px-1 pt-[3px] pb-px [scrollbar-width:none] group-data-horizontal/tabs:h-auto"
              onFocus={event => (event.target as HTMLElement).scrollIntoView?.({ block: "nearest", inline: "nearest" })}>
              {tabs.map(item => (
                <TabsTrigger key={item.value} value={item.value} disabled={item.disabled} className="h-auto flex-none gap-2 rounded-none px-0 pt-1 pb-3 text-base font-semibold group-data-horizontal/tabs:after:bottom-[-1px]">
                  {item.label}
                  {item.count !== undefined && <Badge variant="secondary" className="tabular-nums">{item.count}</Badge>}
                </TabsTrigger>
              ))}
            </TabsList>
            <div className="mb-2 flex shrink-0 items-center gap-1">
              {status}
              <FloatingSheetClose asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" disabled={closeDisabled}>
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </FloatingSheetClose>
            </div>
          </FloatingSheetHeader>
          <Slide.Provider value={slide}>{children}</Slide.Provider>
        </Tabs>
      </FloatingSheetContent>
    </FloatingSheet>
  );
}

/** One tab's scrolling panel. `keepMounted` keeps its state (drafts, marks, scroll) while another tab is shown. */
export function TabbedSheetPanel({ keepMounted, className, ...props }: Omit<ComponentProps<typeof TabsContent>, "forceMount"> & { keepMounted?: boolean }) {
  const slide = useContext(Slide);
  return (
    <TabsContent
      forceMount={keepMounted || undefined}
      className={cn("min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-5 duration-200 ease-out data-[state=active]:animate-in data-[state=active]:fade-in-0", slide, keepMounted && "data-[state=inactive]:hidden", className)}
      {...props}
    />
  );
}
