import { describe, expect, it } from "vitest";
import { safeNext } from "./safeNext";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/memory")).toBe("/memory");
    expect(safeNext("/account?plan=starter")).toBe("/account?plan=starter");
  });

  it("falls back for missing or off-site values", () => {
    expect(safeNext(null)).toBe("/app");
    expect(safeNext("")).toBe("/app");
    expect(safeNext("https://evil.test")).toBe("/app");
    expect(safeNext("//evil.test")).toBe("/app");
  });

  it("rejects backslashes and control characters browsers strip", () => {
    expect(safeNext("/\\evil.test")).toBe("/app");
    expect(safeNext("/\t/evil.test")).toBe("/app");
    expect(safeNext("/\n/evil.test")).toBe("/app");
    expect(safeNext("/\u0000/evil.test")).toBe("/app");
  });

  it("skips the pages that would loop back into the flow", () => {
    expect(safeNext("/auth", ["/auth"])).toBe("/app");
    expect(safeNext("/auth/confirm", ["/auth"])).toBe("/app");
    expect(safeNext("/auth?next=%2Fapp", ["/auth"])).toBe("/app");
    expect(safeNext("/author", ["/auth"])).toBe("/author");
    expect(safeNext("/welcome", ["/welcome"])).toBe("/app");
    expect(safeNext("/welcome?step=2", ["/welcome"])).toBe("/app");
  });
});
