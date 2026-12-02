import assert from "node:assert/strict";
import { test } from "node:test";
import authHandler from "../api/auth-handler.mjs";
import {
  buildGoogleAuthUrl,
  encodeOauthState,
  googleAuthConfigured,
  googleEmailState,
  googleRedirectUri,
  readOauthState,
  safeNextPath,
} from "../server/api/auth.mjs";

test("Google sign-in stays off until both credentials are present", () => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  assert.equal(googleAuthConfigured(), false);

  process.env.GOOGLE_CLIENT_ID = "client-id";
  assert.equal(googleAuthConfigured(), false);

  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  assert.equal(googleAuthConfigured(), true);
});

test("the Google URL carries the callback, scopes, state, and account picker", () => {
  process.env.GOOGLE_CLIENT_ID = "client-id";
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";

  const url = new URL(buildGoogleAuthUrl({ origin: "https://example.test/", state: "state-123" }));
  assert.equal(`${url.origin}${url.pathname}`, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("redirect_uri"), "https://example.test/api/auth/google/callback");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("state"), "state-123");
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(googleRedirectUri("https://example.test/"), "https://example.test/api/auth/google/callback");
});

test("unconfigured Google sign-in fails with a setup message", () => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  assert.throws(() => buildGoogleAuthUrl({ origin: "https://example.test", state: "state" }), /not configured/);
});

test("only same-site paths survive as a post-sign-in destination", () => {
  assert.equal(safeNextPath("/app"), "/app");
  assert.equal(safeNextPath("/account?plan=starter"), "/account?plan=starter");
  assert.equal(safeNextPath("https://evil.test"), "/app");
  assert.equal(safeNextPath("//evil.test"), "/app");
  assert.equal(safeNextPath("/\\evil.test"), "/app");
  assert.equal(safeNextPath("/\t/evil.test"), "/app");
  assert.equal(safeNextPath("/\n/evil.test"), "/app");
  assert.equal(safeNextPath("/\u0000/evil.test"), "/app");
  assert.equal(safeNextPath("/auth?next=%2Fapp"), "/app");
  assert.equal(safeNextPath(""), "/app");
  assert.equal(safeNextPath(null), "/app");
});

test("the production auth handler keeps next in the URL for Google", async () => {
  process.env.GOOGLE_CLIENT_ID = "client-id";
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  const headers = {};
  const req = {
    method: "GET",
    url: "/api/auth-handler?action=google&next=%2Faccount%3Fplan%3Dstarter",
    headers: { host: "www.example.test", "x-forwarded-proto": "https" },
  };
  const res = {
    statusCode: 200,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end() {},
  };

  await authHandler(req, res);

  assert.equal(res.statusCode, 302);
  const location = new URL(headers.location);
  assert.equal(location.searchParams.get("redirect_uri"), "https://www.example.test/api/auth/google/callback");
  const cookie = String(headers["set-cookie"]);
  const value = cookie.slice(cookie.indexOf("=") + 1, cookie.indexOf(";"));
  assert.deepEqual(readOauthState(value), {
    state: location.searchParams.get("state"),
    next: "/account?plan=starter",
  });
});

test("a Google email that already exists links to that account, never duplicates it", () => {
  // Signed up with a password first, now using Google: link the subject.
  assert.equal(googleEmailState({ google_sub: null }, "google-1"), "link");
  // Already linked to this same Google account: reuse it.
  assert.equal(googleEmailState({ google_sub: "google-1" }, "google-1"), "link");
  // Linked to a different Google account: refuse instead of overwriting.
  assert.equal(googleEmailState({ google_sub: "google-2" }, "google-1"), "conflict");
  // No account on that email yet: safe to create one.
  assert.equal(googleEmailState(undefined, "google-1"), "create");
});

test("the OAuth state round trips, expires, and rejects tampering", () => {
  const encoded = encodeOauthState({ state: "abcdefghijklmnopqrstuvwxyz", next: "/listen" });
  assert.deepEqual(readOauthState(encoded), { state: "abcdefghijklmnopqrstuvwxyz", next: "/listen" });

  const unsafe = encodeOauthState({ state: "abcdefghijklmnopqrstuvwxyz", next: "https://evil.test" });
  assert.equal(readOauthState(unsafe)?.next, "/app");

  const expired = encodeOauthState({
    state: "abcdefghijklmnopqrstuvwxyz",
    next: "/app",
    issued: Date.now() - 11 * 60_000,
  });
  assert.equal(readOauthState(expired), null);

  assert.equal(readOauthState("not-a-state"), null);
  assert.equal(readOauthState(""), null);
  assert.equal(readOauthState(encoded.slice(0, 8)), null);
});
