import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";

import { IconEye, IconEyeOff, IconMinus, IconPlus } from "@/components/shared/icons";
import { cn } from "@/lib/utils";
import * as React from "react";
import { cva } from "class-variance-authority";

export interface AppInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  containerClassName?: string;
  required?: boolean;
  asterisk?: boolean;
  variant?: "sm" | "md" | "lg" | "xl";
}

const inputVariants = cva("", {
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
})

export const TextInput = React.forwardRef<HTMLInputElement, AppInputProps>(
  ({ label, error, className, containerClassName, required, asterisk, variant, type, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = props.id ?? generatedId;
    const errorId = `${inputId}-error`;
    const [passwordVisible, setPasswordVisible] = React.useState(false);
    const isPassword = type === "password";
    return (
      <div className={cn("flex flex-col gap-2 w-full", containerClassName)}>
        {label && <Label htmlFor={inputId} className={cn(error && "text-destructive")}>{label}{asterisk && <span className="text-destructive -ml-1.5">*</span>}</Label>}
        {isPassword ? (
          <InputGroup className={cn(inputVariants({ variant }), error && "border-destructive ring-3 ring-destructive/20")}>
            <InputGroupInput
              id={inputId}
              ref={ref}
              type={passwordVisible ? "text" : "password"}
              required={required}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              className={className}
              {...props}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-label={passwordVisible ? "Hide password" : "Show password"}
                aria-pressed={passwordVisible}
                onClick={() => setPasswordVisible((visible) => !visible)}
                size="icon-sm"
              >
                {passwordVisible ? <IconEyeOff aria-hidden="true" /> : <IconEye aria-hidden="true" />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        ) : (
          <Input
            id={inputId}
            ref={ref}
            type={type}
            required={required}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className={cn(inputVariants({ variant }), error && "border-destructive", className)}
            {...props}
          />
        )}
        {error && <span id={errorId} role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    );
  }
);
TextInput.displayName = "TextInput";

export const PhoneInput = React.forwardRef<HTMLInputElement, AppInputProps & { country?: string }>(
  ({ label, country = "+20", error, className, containerClassName, required, asterisk, variant, onChange, value, defaultValue, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = props.id ?? generatedId;
    const errorId = `${inputId}-error`;
    const toNationalValue = (input: string | number | readonly string[] | undefined) => {
      if (typeof input !== "string" || country !== "+20") return input;
      return input.trim().replace(/^0020/, "").replace(/^\+20/, "").replace(/^20/, "").replace(/^0/, "");
    };
    return (
      <div className={cn("flex flex-col gap-2 w-full", containerClassName)}>
        {label && <Label htmlFor={inputId} className={cn(error && "text-destructive")}>{label}{asterisk && <span className="text-destructive -ml-1.5">*</span>}</Label>}
        <InputGroup className={cn(inputVariants({ variant }))} aria-invalid={Boolean(error)}>
          <InputGroupAddon className={cn(error && "border-destructive text-destructive" )}>
            {country}
          </InputGroupAddon>
          <InputGroupInput
            id={inputId}
            ref={ref}
            inputMode="tel"
            autoComplete="tel-national"
            value={toNationalValue(value)}
            defaultValue={toNationalValue(defaultValue)}
            onChange={(event) => {
              const nationalValue = toNationalValue(event.currentTarget.value);
              if (typeof nationalValue === "string") event.currentTarget.value = nationalValue;
              onChange?.(event);
            }}
            required={required}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className={cn(error && "border-destructive", className)}
            {...props}
          />
        </InputGroup>
        {error && <span id={errorId} role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    );
  }
);
PhoneInput.displayName = "PhoneInput";

export const NumberInput = React.forwardRef<HTMLInputElement, AppInputProps & { min?: number; max?: number; step?: number }>(
  (
    {
      label,
      error,
      variant,
      className,
      containerClassName,
      required,
      asterisk,
      min,
      max,
      step,
      value,
      defaultValue,
      onChange,
      disabled,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = props.id ?? generatedId;
    const errorId = `${inputId}-error`;
    const innerRef = React.useRef<HTMLInputElement>(null);
    React.useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

    const stepNum = step !== undefined ? Number(step) : 1;
    const minNum = min !== undefined ? Number(min) : undefined;
    const maxNum = max !== undefined ? Number(max) : undefined;

    const clampAndStep = React.useCallback(
      (delta: number) => {
        const el = innerRef.current;
        if (!el || disabled) return;

        const controlled = value !== undefined;
        let current: number;
        if (controlled) {
          if (value === "" || value === null) {
            current = minNum !== undefined && !Number.isNaN(minNum) ? minNum : 0;
          } else {
            current = typeof value === "number" ? value : parseFloat(String(value));
          }
        } else {
          current = parseFloat(el.value);
        }
        if (Number.isNaN(current)) {
          current = minNum !== undefined && !Number.isNaN(minNum) ? minNum : 0;
        }

        let next = current + delta * stepNum;
        if (minNum !== undefined && !Number.isNaN(minNum)) next = Math.max(minNum, next);
        if (maxNum !== undefined && !Number.isNaN(maxNum)) next = Math.min(maxNum, next);

        const str = String(next);

        if (controlled && onChange) {
          onChange({
            target: { ...el, value: str, name: el.name },
            currentTarget: el,
          } as React.ChangeEvent<HTMLInputElement>);
          return;
        }

        el.value = str;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      [value, disabled, stepNum, minNum, maxNum, onChange]
    );

    return (
      <div className={cn("flex flex-col gap-2 w-full", containerClassName)}>
        {label && (
          <Label htmlFor={inputId} className={cn(error && "text-destructive")}>
            {label}
            {asterisk && <span className="text-destructive -ml-1.5">*</span>}
          </Label>
        )}
        <InputGroup
          className={cn(
            variant === "sm" ? "h-6" : variant === "md" ? "h-8" : variant === "lg" ? "h-10" : variant === "xl" ? "h-12" : "h-9", "w-full",
          )}
        >
          <InputGroupInput
            ref={innerRef}
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            defaultValue={defaultValue}
            onChange={onChange}
            disabled={disabled}
            required={required}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
            className={cn(
              "h-full",
              "[-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
              error && "text-destructive",
              className
            )}
            {...props}
            id={inputId}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-xs"
              disabled={disabled}
              aria-label="Decrease value"
              onClick={(event) => {
                event.preventDefault();
                clampAndStep(-1);
              }}
            >
              <IconMinus className="size-3.5" />
            </InputGroupButton>
            <InputGroupButton
              size="icon-xs"
              disabled={disabled}
              aria-label="Increase value"
              onClick={(event) => {
                event.preventDefault();
                clampAndStep(1);
              }}
            >
              <IconPlus className="size-3.5" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {error && <span id={errorId} role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    );
  }
);
NumberInput.displayName = "NumberInput";

export { DateInput, DateRangeInput, type DateInputProps, type DateRangeInputProps } from "./app-date-input";
