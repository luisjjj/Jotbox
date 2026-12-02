import { describe, expect, it, vi } from "vitest";

const { capture } = vi.hoisted(() => ({ capture: vi.fn() }));

vi.mock("./posthog", () => ({ default: { capture }, posthogEnabled: true }));

import { reportCspViolation } from "./cspReport";

function violation(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    effectiveDirective: "script-src",
    violatedDirective: "script-src-elem",
    blockedURI: "https://evil.test/widget.js",
    disposition: "report",
    sourceFile: "https://www.jotbox.online/assets/index.js",
    lineNumber: 12,
    ...overrides,
  } as unknown as SecurityPolicyViolationEvent;
}

describe("reportCspViolation", () => {
  it("sends a violation to PostHog once", () => {
    reportCspViolation(violation());
    reportCspViolation(violation());
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(
      "csp_violation",
      expect.objectContaining({
        directive: "script-src",
        blocked_uri: "https://evil.test/widget.js",
        disposition: "report",
      }),
    );
  });

  it("sends a distinct violation separately", () => {
    reportCspViolation(
      violation({ effectiveDirective: "connect-src", blockedURI: "https://api.other.test" }),
    );
    expect(capture).toHaveBeenCalledWith(
      "csp_violation",
      expect.objectContaining({
        directive: "connect-src",
        blocked_uri: "https://api.other.test",
      }),
    );
  });
});
