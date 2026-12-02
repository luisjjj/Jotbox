import posthog, { posthogEnabled } from "./posthog";

const MAX_REPORTS = 25;
const seen = new Set<string>();

/**
 * Report-only CSP violations are invisible unless someone reads the console,
 * so send the first few per page to PostHog and drop repeats.
 */
export function reportCspViolation(event: SecurityPolicyViolationEvent) {
  if (!posthogEnabled) return;
  if (seen.size >= MAX_REPORTS) return;
  const directive = event.effectiveDirective || event.violatedDirective;
  const key = [directive, event.blockedURI, event.sourceFile, event.lineNumber].join("|");
  if (seen.has(key)) return;
  seen.add(key);
  posthog.capture("csp_violation", {
    directive,
    blocked_uri: event.blockedURI,
    disposition: event.disposition,
    source_file: event.sourceFile,
    line: event.lineNumber,
    page: typeof window === "undefined" ? "" : window.location.pathname,
  });
}

export function installCspReporter() {
  if (typeof document === "undefined") return;
  document.addEventListener("securitypolicyviolation", reportCspViolation);
}
