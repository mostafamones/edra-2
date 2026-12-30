import { PARAMETER_COUNT } from "./library";
import type { MessageKind } from "./templates";

/** The template fields compatibility needs (mirrors the adapter's AccountTemplate). */
export type TemplateFacts = {
  status: string; category: string;
  bodyParameters: number[] | null;
  needsExtraParameters: boolean;
};

export type TemplateProblem = "missing" | "not_approved" | "category" | "parameters" | "extra_parameters";

/**
 * Why an academy template can't carry an update type, or null when it can: it must exist, be
 * approved, not be an authentication template, take exactly the update's positional body parameters
 * {{1}}…{{n}}, and need nothing else at send time (no media or variable header, no dynamic buttons).
 */
export function templateProblem(template: TemplateFacts | undefined, kind: MessageKind): TemplateProblem | null {
  if (!template) return "missing";
  if (template.status !== "APPROVED") return "not_approved";
  if (template.category === "AUTHENTICATION") return "category";
  const count = PARAMETER_COUNT[kind];
  const params = template.bodyParameters;
  if (!params || params.length !== count || params.some((value, index) => value !== index + 1)) return "parameters";
  if (template.needsExtraParameters) return "extra_parameters";
  return null;
}

/** Meta template status events that leave a template usable. */
export const USABLE_TEMPLATE_EVENTS = new Set(["APPROVED", "REINSTATED", "FLAGGED"]);
