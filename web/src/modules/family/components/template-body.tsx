import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A placeholder's sample value: by name (`{{student}}`) or position (`{{1}}`). */
const valueOf = (parameters: string[] | Record<string, string>, key: string) =>
  Array.isArray(parameters) ? parameters[Number(key) - 1] : parameters[key];
const TOKEN = /(\{\{\s*\w+\s*\}\})/g;
const KEY = /^\{\{\s*(\w+)\s*\}\}$/;

/**
 * A template body with its `{{name}}` or `{{n}}` placeholders shown as chips. While the nearest `group/template`
 * ancestor is hovered or focused, each chip morphs into its sample value: its width eases between
 * the two and the text cross-fades, so the eye can follow it.
 */
export function TemplateBody({ body, parameters, dir, className }: { body: string; parameters: string[] | Record<string, string>; dir?: "rtl" | "ltr" | "auto"; className?: string }) {
  const parts = body.split(TOKEN);
  return (
    <p dir={dir ?? "auto"} className={cn("whitespace-pre-wrap break-words text-sm leading-relaxed", className)}>
      {parts.map((part, index) => {
        const match = KEY.exec(part);
        if (!match) return <Fragment key={index}>{part}</Fragment>;
        const value = valueOf(parameters, match[1]);
        return <Placeholder key={index} token={part} value={value ?? part} />;
      })}
    </p>
  );
}

/**
 * One placeholder chip. Both texts are measured so the chip can animate between explicit widths
 * (CSS cannot transition between two auto widths). Until measured, it takes the placeholder's size.
 */
function Placeholder({ token, value }: { token: string; value: string }) {
  const tokenRef = useRef<HTMLSpanElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const [widths, setWidths] = useState<{ token: number; value: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      if (tokenRef.current && valueRef.current) setWidths({ token: tokenRef.current.offsetWidth, value: valueRef.current.offsetWidth });
    };
    measure();
    // Fonts loading or the language switching change the widths.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    if (tokenRef.current) observer.observe(tokenRef.current);
    if (valueRef.current) observer.observe(valueRef.current);
    return () => observer.disconnect();
  }, [token, value]);
  return (
    <span style={widths ? { "--token": `${widths.token}px`, "--value": `${widths.value}px` } as React.CSSProperties : undefined}
      className={cn("relative inline-block overflow-hidden whitespace-nowrap rounded-md bg-muted align-bottom leading-5",
        "transition-[width,background-color] duration-300 ease-out motion-reduce:transition-none",
        "group-hover/template:bg-primary/10 group-focus-visible/template:bg-primary/10",
        widths && "[width:var(--token)] group-hover/template:[width:var(--value)] group-focus-visible/template:[width:var(--value)]")}>
      <span ref={tokenRef} dir="ltr" aria-hidden="true"
        className="inline-block px-1.5 text-[0.8125rem] text-muted-foreground tabular-nums transition-opacity duration-200 motion-reduce:transition-none group-hover/template:opacity-0 group-focus-visible/template:opacity-0">
        {token}
      </span>
      <span ref={valueRef}
        className="absolute start-0 top-0 px-1 text-foreground opacity-0 transition-opacity delay-75 duration-200 motion-reduce:transition-none group-hover/template:opacity-100 group-focus-visible/template:opacity-100">
        {value}
      </span>
    </span>
  );
}

/** One message as parents see it: a chat bubble under its label, filled with sample data on hover or focus. */
export function MessageBubble({ label, body, parameters, dir, action, status }: {
  label: string; body: string | null; parameters: string[] | Record<string, string>; dir: "rtl" | "ltr" | "auto"; action?: ReactNode; status?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {action}
      </div>
      {status}
      {body ? (
        <div tabIndex={0} aria-label={`${label} message`}
          className="group/template w-fit max-w-full rounded-2xl rounded-ss-sm bg-background px-3.5 py-2.5 shadow-xs ring-1 ring-foreground/5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 rtl:rounded-ss-2xl rtl:rounded-se-sm">
          <TemplateBody body={body} parameters={parameters} dir={dir} />
        </div>
      ) : <p className="rounded-2xl border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">No template</p>}
    </div>
  );
}

/** A template body with every placeholder filled, the filled values emphasized: what the parent reads. */
export function FilledBody({ body, parameters, dir, className }: { body: string; parameters: string[] | Record<string, string>; dir?: "rtl" | "ltr" | "auto"; className?: string }) {
  return (
    <p dir={dir ?? "auto"} className={cn("whitespace-pre-wrap break-words text-sm leading-relaxed", className)}>
      {body.split(TOKEN).map((part, index) => {
        const match = KEY.exec(part);
        return match ? <span key={index} className="font-semibold">{valueOf(parameters, match[1]) ?? part}</span> : <Fragment key={index}>{part}</Fragment>;
      })}
    </p>
  );
}
