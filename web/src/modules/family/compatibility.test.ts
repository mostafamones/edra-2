import { describe, expect, it } from "vitest";

import { templateProblem } from "./compatibility";

const template = { status: "APPROVED", category: "UTILITY", bodyParameters: [1, 2, 3, 4], needsExtraParameters: false };

describe("templateProblem", () => {
  it("accepts an approved template with exactly the update's positional parameters", () => {
    expect(templateProblem(template, "absence")).toBeNull();
    expect(templateProblem({ ...template, category: "MARKETING" }, "absence")).toBeNull();
  });

  it("names why a template can't carry an update", () => {
    expect(templateProblem(undefined, "absence")).toBe("missing");
    expect(templateProblem({ ...template, status: "PAUSED" }, "absence")).toBe("not_approved");
    expect(templateProblem({ ...template, category: "AUTHENTICATION" }, "absence")).toBe("category");
    expect(templateProblem(template, "result")).toBe("parameters");
    expect(templateProblem({ ...template, bodyParameters: [1, 2, 3, 5] }, "absence")).toBe("parameters");
    expect(templateProblem({ ...template, bodyParameters: null }, "absence")).toBe("parameters");
    expect(templateProblem({ ...template, needsExtraParameters: true }, "absence")).toBe("extra_parameters");
  });
});
