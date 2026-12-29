/** Filled cards are the default; border cards are for nested surfaces that already share the card's fill, such as a floating sheet. */
export type CardVariant = "filled" | "border";

export function cardVariant(variant: CardVariant = "filled") {
  return variant === "border" ? "border bg-transparent shadow-none dark:shadow-none" : "";
}
