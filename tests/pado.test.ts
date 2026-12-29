import { describe, expect, test } from "bun:test";

import { orderProblem, projectLabel, type PadoNewOrder } from "../src/shared/pado";

const order = (over: Partial<PadoNewOrder> = {}): PadoNewOrder => ({
  project: "github.com-me-shop",
  title: "Add VAT",
  intent: "Prices must include tax",
  done_when: "gross(1000) is 1100",
  area: [],
  limits: [],
  engine: "claude",
  mode: "build",
  owner: "",
  due: "",
  ...over,
});

describe("projectLabel", () => {
  test("a hosted project is known by its repository name", () => {
    expect(projectLabel("github.com-givememonkblanc-manta-ide")).toBe("manta-ide");
    expect(projectLabel("github.com-me-shop")).toBe("shop");
  });
  test("a local project drops the prefix and the hash", () => {
    expect(projectLabel("local-ai-spc-e569689f")).toBe("ai-spc");
  });
  test("anything else is shown as it is", () => {
    expect(projectLabel("odd")).toBe("odd");
    expect(projectLabel("")).toBe("");
  });
});

describe("orderProblem", () => {
  test("a complete order can be given", () => {
    expect(orderProblem(order())).toBeNull();
  });
  test("an order needs a project, what, why and when it is done — in that order", () => {
    expect(orderProblem(order({ project: "" }))).toBe("project");
    expect(orderProblem(order({ title: "  " }))).toBe("title");
    expect(orderProblem(order({ intent: "" }))).toBe("intent");
    expect(orderProblem(order({ done_when: "\n" }))).toBe("done_when");
    expect(orderProblem(order({ project: "", done_when: "" }))).toBe("project");
  });
});
