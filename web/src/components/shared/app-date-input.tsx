import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { AppCalendar as Calendar } from "@/components/shared/app-calendar";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import * as React from "react";
import type { DateRange } from "react-day-picker";
import { cva } from "class-variance-authority";

const dateInputVariants = cva("", {
  variants: {
    variant: {
      sm: "h-6",
      md: "h-10",
      lg: "h-12",
      xl: "h-14",
    },
  },
  defaultVariants: {
    variant: "md",
  },
});

export type DateInputProps = {
  label?: string;
  value?: Date | string | null;
  onSelect: (date: Date | undefined) => void;
  /** When used with react-hook-form, map `field.onChange` to `onSelect` or pass both. */
  onChange?: (date: Date | undefined) => void;
  error?: string;
  placeholder?: string;
  required?: boolean;
  asterisk?: boolean;
  containerClassName?: string;
  /** Matches TextInput / NumberInput sizing (trigger uses button + input styles). */
  variant?: "sm" | "md" | "lg" | "xl";
} & Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "onChange" | "onSelect" | "type" | "children" | "value"
>;

export const DateInput = React.forwardRef<HTMLButtonElement, DateInputProps>(
  (
    {
      label,
      value,
      onSelect,
      onChange,
      error,
      placeholder = "Pick a date",
      required,
      asterisk,
      variant,
      className,
      containerClassName,
      disabled,
      name,
      ...buttonProps
    },
    ref
  ) => {
    const generatedId = React.useId();
    const triggerId = buttonProps.id ?? generatedId;
    const errorId = `${triggerId}-error`;
    const dateValue = value ? new Date(value) : undefined;

    const handleSelect = (date: Date | undefined) => {
      onSelect(date);
      onChange?.(date);
    };

    return (
      <div className={cn("flex flex-col gap-2 w-full", containerClassName)}>
        {label && (
          <Label htmlFor={triggerId} className={cn(error && "text-destructive")}>
            {label}
            {asterisk && <span className="text-destructive -ml-1.5">*</span>}
          </Label>
        )}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              ref={ref}
              variant="outline"
              type="button"
              name={name}
              disabled={disabled}
              className={cn(
                dateInputVariants({ variant }),
                "w-full justify-start text-left px-3 gap-2 text-sm font-normal",
                !dateValue && "text-muted-foreground",
                error && "border-destructive text-destructive",
                className
              )}
              aria-required={required}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              {...buttonProps}
              id={triggerId}
            >
              <HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} className={variant === "sm" ? "size-3" : variant === "md" ? "size-3.5" : variant === "lg" ? "size-4" : "size-4.5"} />
              {dateValue ? format(dateValue, "MMM d, yyyy") : placeholder}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={dateValue}
              onSelect={handleSelect}
              captionLayout={"dropdown"}
            />
          </PopoverContent>
        </Popover>
        {error && <span id={errorId} role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    );
  }
);
DateInput.displayName = "DateInput";

export interface DateRangeInputProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onSelect' | 'value'> {
  label?: string;
  value?: DateRange | undefined;
  onSelect: (date: DateRange | undefined) => void;
  error?: string;
  placeholder?: string;
  numberOfMonths?: number;
  required?: boolean;
  asterisk?: boolean;
}

export function DateRangeInput({
  label,
  value,
  onSelect,
  error,
  placeholder = "Pick a date range",
  numberOfMonths = 2,
  className,
  required,
  asterisk,
  ...props
}: DateRangeInputProps) {
  const triggerId = React.useId();
  const errorId = `${triggerId}-error`;
  return (
    <div className={cn("flex flex-col gap-2 w-full", className)} {...props}>
      {label && <Label htmlFor={triggerId} className={cn(error && "text-destructive")}>{label}{asterisk && <span className="text-destructive -ml-1.5">*</span>}</Label>}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={cn(
              "w-full justify-start text-left font-normal px-3",
              !value && "text-muted-foreground",
              error && "border-destructive text-destructive"
            )}
            id={triggerId}
            aria-required={required}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
          >
            <HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} className="mr-2 size-4" />
            {value?.from ? (
              value.to ? (
                <>
                  {format(value.from, "MMM d, yyyy")} - {format(value.to, "MMM d, yyyy")}
                </>
              ) : (
                format(value.from, "MMM d, yyyy")
              )
            ) : (
              <span>{placeholder}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="range"
            defaultMonth={value?.from}
            selected={value}
            onSelect={onSelect}
            numberOfMonths={numberOfMonths}
            className="p-3"
          />
        </PopoverContent>
      </Popover>
      {error && <span id={errorId} role="alert" className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
