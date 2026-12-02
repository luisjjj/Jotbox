const UNSAFE_CHARS = /[\u0000-\u001f\u007f\\]/;

/**
 * Keeps a post-login redirect on this site. Browsers treat "\" as "/" and
 * strip tabs and newlines from a URL, so "/\evil.test" and "/\t/evil.test"
 * would resolve to "//evil.test", which is another host.
 */
export function safeNext(value: string | null, blockedPrefixes: string[] = [], fallback = "/app"): string {
  if (!value) return fallback;
  if (UNSAFE_CHARS.test(value)) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  for (const prefix of blockedPrefixes) {
    if (
      value === prefix ||
      value.startsWith(`${prefix}/`) ||
      value.startsWith(`${prefix}?`) ||
      value.startsWith(`${prefix}#`)
    ) {
      return fallback;
    }
  }
  return value;
}
