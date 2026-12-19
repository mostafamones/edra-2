import { beforeEach, describe, expect, it } from "vitest";

import { beginPickerExemption, isPickerExempt, PICKER_GRACE_MS, PICKER_MAX_MS, resetPickerExemptions } from "./picker";

let now = 0;
beforeEach(() => { now = 1_000_000; resetPickerExemptions(() => now); });

describe("picker exemption", () => {
  it("covers the open chooser and a short grace after it ends", () => {
    expect(isPickerExempt()).toBe(false);
    const end = beginPickerExemption();
    now += 30_000;
    expect(isPickerExempt()).toBe(true);
    end();
    now += PICKER_GRACE_MS - 1;
    expect(isPickerExempt()).toBe(true);
    now += 1;
    expect(isPickerExempt()).toBe(false);
  });

  it("expires an exemption that never ends and ignores repeated ends", () => {
    const end = beginPickerExemption();
    now += PICKER_MAX_MS;
    expect(isPickerExempt()).toBe(false);
    end();
    expect(isPickerExempt()).toBe(false);
    const again = beginPickerExemption();
    again();
    now += PICKER_GRACE_MS;
    again();
    expect(isPickerExempt()).toBe(false);
  });
});
