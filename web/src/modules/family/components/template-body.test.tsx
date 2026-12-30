// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TemplateBody } from "./template-body";

describe("TemplateBody", () => {
  it("shows each placeholder as a chip holding both its token and its sample value", () => {
    const { container } = render(<TemplateBody body="Hello {{1}}, from {{2}}." parameters={["Sara", "Nile Academy"]} />);
    const chips = [...container.querySelectorAll("p > span")];
    expect(chips).toHaveLength(2);
    expect(chips.map(chip => [...chip.children].map(child => child.textContent))).toEqual([["{{1}}", "Sara"], ["{{2}}", "Nile Academy"]]);
    // The value fades in over the token while the group is hovered; assistive technology reads the value.
    expect(chips[0].children[0].getAttribute("aria-hidden")).toBe("true");
    expect(chips[0].children[1].className).toContain("group-hover/template:opacity-100");
    expect(container.textContent).toBe("Hello {{1}}Sara, from {{2}}Nile Academy.");
  });
});
