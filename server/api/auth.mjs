import crypto from "node:crypto";
import { z } from "zod";
import { query } from "./pg.mjs";
import { hashPassword, token, tokenHash, verifyPassword } from "./passwords.mjs";
import { isReferralSlug } from "./referrals.mjs";
import {
  appUrlFor,
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
} from "./email.mjs";
import {
  HttpError,
  assertSameOrigin,
  clientIp,
  isSecureRequest,
  parseCookies,
  readJson,
  requireMethod,
  sendJson,
  serializeCookie,
  userAgent,
} from "./http.mjs";

const COOKIE = "jotbox_session";
const REFERRAL_COOKIE = "jotbox_ref";
const OAUTH_COOKIE = "jotbox_oauth";
const SESSION_DAYS = 30;
const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;
const RESET_MINUTES = 60;
const OAUTH_STATE_MINUTES = 10;

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export const DASHBOARD_ROLES = ["student", "seminar", "hobbyist", "team"];

const registerSchema = z.object({
  name: z.string().trim().max(80, "Name is too long.").optional().default(""),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  password: z.string().min(8, "Use at least 8 characters.").max(200, "Password is too long."),
});

const profileSchema = z.object({
  role: z.enum(DASHBOARD_ROLES),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  password: z.string().min(1, "Enter your password.").max(200),
});

const forgotSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
});

const resetSchema = z.object({
  token: z.string().trim().min(20, "That reset link is not valid.").max(300),
  password: z.string().min(8, "Use at least 8 characters.").max(200, "Password is too long."),
});

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name || "",
    role: row.dashboard_role || null,
    onboardedAt: row.onboarded_at ? new Date(row.onboarded_at).getTime() : null,
    createdAt: row.created_at ? new Date(row.created_at).getTime() : undefined,
  };
}

function validationMessage(result) {
  return result.error?.issues?.[0]?.message || "Check the details and try again.";
}

function googleClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
  return { clientId, clientSecret, configured: Boolean(clientId && clientSecret) };
}

export function googleAuthConfigured() {
  return googleClient().configured;
}

export function googleRedirectUri(origin) {
  return `${String(origin).replace(/\/+$/, "")}/api/auth/google/callback`;
}

// The state cookie is host-scoped, so the callback has to return to the same
// host the person started on. JOTBOX_PUBLIC_URL may point at the apex while
// people browse www, so the request itself decides here.
function authOrigin(req) {
  const proto =
    String(req.headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim() || (req.socket?.encrypted ? "https" : "http");
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3100";
  return `${proto}://${host}`;
}

export function safeNextPath(value) {
  const path = typeof value === "string" ? value.trim() : "";
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/auth")) return "/app";
  // Browsers treat "\" as "/" and strip tabs and newlines, so "/\evil.test"
  // and "/\t/evil.test" would both land on another host.
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return "/app";
  return path;
}

export function encodeOauthState({ state, next, issued = Date.now() }) {
  return Buffer.from(JSON.stringify({ state, next: safeNextPath(next), issued })).toString("base64url");
}

export function readOauthState(value) {
  try {
    const parsed = JSON.parse(Buffer.from(String(value || ""), "base64url").toString("utf8"));
    if (!parsed || typeof parsed.state !== "string" || parsed.state.length < 20) return null;
    if (typeof parsed.issued !== "number" || Date.now() - parsed.issued > OAUTH_STATE_MINUTES * 60_000) return null;
    return { state: parsed.state, next: safeNextPath(parsed.next) };
  } catch {
    return null;
  }
}

function stateMatches(expected, actual) {
  const left = Buffer.from(String(expected || ""));
  const right = Buffer.from(String(actual || ""));
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function buildGoogleAuthUrl({ origin, state }) {
  const { clientId, configured } = googleClient();
  if (!configured) throw new HttpError(503, "Google sign-in is not configured on this deployment.");
  if (!state) throw new HttpError(400, "Google sign-in could not start. Try again.");
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", googleRedirectUri(origin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

function oauthCookie(req, value, maxAge) {
  return serializeCookie(OAUTH_COOKIE, value, {
    maxAge,
    secure: isSecureRequest(req),
    sameSite: "Lax",
    path: "/api/auth",
  });
}

function googleErrorRedirect(res, code, next) {
  const params = new URLSearchParams({ error: code });
  if (next && next !== "/app") params.set("next", next);
  res.statusCode = 302;
  res.setHeader("Location", `/auth?${params.toString()}`);
  res.end();
}

async function exchangeGoogleCode(code, origin) {
  const { clientId, clientSecret } = googleClient();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: googleRedirectUri(origin),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token) {
    throw new HttpError(502, data?.error_description || data?.error || "Google did not finish the sign-in.");
  }
  return data.access_token;
}

async function googleProfile(accessToken) {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.sub || !data?.email) {
    throw new HttpError(502, "Google did not return an account for this sign-in.");
  }
  return {
    sub: String(data.sub),
    email: String(data.email).trim().toLowerCase(),
    emailVerified: data.email_verified === true,
    name: String(data.name || "").trim().slice(0, 80),
  };
}

// Decides what a Google sign-in should do with an email that already exists on
// a JotBox account: link the Google subject to it instead of creating a
// duplicate user. A different stored subject is a real conflict.
export function googleEmailState(existing, sub) {
  if (!existing) return "create";
  if (existing.google_sub && existing.google_sub !== sub) return "conflict";
  return "link";
}

async function userForGoogle(profile, req) {
  const columns = "id, email, name, google_sub, dashboard_role, onboarded_at, created_at";
  const bySub = await query(`select ${columns} from users where google_sub = $1 limit 1`, [profile.sub]);
  if (bySub.rows[0]) return bySub.rows[0];

  const byEmail = await query(`select ${columns} from users where lower(email) = $1 limit 1`, [profile.email]);
  if (byEmail.rows[0]) {
    const row = byEmail.rows[0];
    if (googleEmailState(row, profile.sub) === "conflict") {
      throw new HttpError(409, "This email is already linked to a different Google account.");
    }
    const linked = await query(
      `update users
          set google_sub = $2,
              name = case when length(trim(name)) = 0 then $3 else name end,
              updated_at = now()
        where id = $1
        returning ${columns}`,
      [row.id, profile.sub, profile.name],
    );
    return linked.rows[0];
  }

  const partnerId = await referralPartnerFor(profile.email, req);
  try {
    const inserted = await query(
      `insert into users (email, name, password_hash, google_sub, referral_partner_id, referred_at)
       values ($1, $2, null, $3, $4, $5)
       returning ${columns}`,
      [profile.email, profile.name, profile.sub, partnerId, partnerId ? new Date() : null],
    );
    const user = inserted.rows[0];
    await sendWelcomeEmail(publicUser(user)).catch((error) => {
      console.error("[jotbox-auth] welcome email failed", error instanceof Error ? error.message : error);
    });
    return user;
  } catch (error) {
    if (error?.code === "23505") {
      const retry = await query(`select ${columns} from users where google_sub = $1 limit 1`, [profile.sub]);
      if (retry.rows[0]) return retry.rows[0];
    }
    throw error;
  }
}

async function countAttempts(kind, key, minutes) {
  const result = await query(
    `select count(*)::int as count
       from auth_attempts
      where kind = $1 and key = $2 and created_at > now() - ($3::int * interval '1 minute')`,
    [kind, key, minutes],
  );
  return result.rows[0]?.count ?? 0;
}

async function recordAttempt(kind, key) {
  await query("insert into auth_attempts (kind, key) values ($1, $2)", [kind, key]);
  if (Math.random() < 0.05) {
    await query("delete from auth_attempts where created_at < now() - interval '2 days'");
  }
}

async function clearAttempts(kind, key) {
  await query("delete from auth_attempts where kind = $1 and key = $2", [kind, key]);
}

async function referralPartnerFor(email, req) {
  const raw = parseCookies(req)[REFERRAL_COOKIE];
  const slug = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!isReferralSlug(slug)) return null;
  try {
    const result = await query(
      "select id, email from referral_partners where slug = $1 and active = true limit 1",
      [slug],
    );
    const partner = result.rows[0];
    if (!partner) return null;
    if (partner.email && String(partner.email).toLowerCase() === email) return null;
    return partner.id;
  } catch (error) {
    console.error("[jotbox-auth] referral lookup failed", error instanceof Error ? error.message : error);
    return null;
  }
}

async function issueSession(userId, req, res) {
  await query("delete from auth_sessions where expires_at < now()");
  const raw = token();
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await query(
    `insert into auth_sessions (user_id, token_hash, user_agent, ip, expires_at)
     values ($1, $2, $3, $4, $5)`,
    [userId, tokenHash(raw), userAgent(req), clientIp(req), expiresAt],
  );
  res.setHeader(
    "Set-Cookie",
    serializeCookie(COOKIE, raw, {
      maxAge: SESSION_SECONDS,
      secure: isSecureRequest(req),
      sameSite: "Lax",
      path: "/",
    }),
  );
}

export async function currentSession(req) {
  const raw = parseCookies(req)[COOKIE];
  if (!raw || raw.length < 20) return null;
  const result = await query(
    `select s.id as session_id, s.user_id, s.expires_at, u.id, u.email, u.name,
            u.dashboard_role, u.onboarded_at, u.created_at
       from auth_sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()
      limit 1`,
    [tokenHash(raw)],
  );
  const row = result.rows[0];
  if (!row) return null;

  await query(
    "update auth_sessions set last_seen_at = now() where id = $1 and last_seen_at < now() - interval '1 hour'",
    [row.session_id],
  );
  return { sessionId: row.session_id, user: publicUser(row) };
}

export async function requireSession(req) {
  const session = await currentSession(req);
  if (!session) throw new HttpError(401, "Sign in to continue.");
  return session;
}

export async function handleRegister(req, res) {
  requireMethod(req, ["POST"]);
  assertSameOrigin(req);
  const parsed = registerSchema.safeParse(await readJson(req, 20_000));
  if (!parsed.success) throw new HttpError(400, validationMessage(parsed));

  const ip = clientIp(req);
  const registrations = await countAttempts("register_ip", ip, 60);
  if (registrations >= 30) throw new HttpError(429, "Too many sign-up attempts. Try again in an hour.");
  await recordAttempt("register_ip", ip);

  const { email, password, name } = parsed.data;
  const passwordHash = await hashPassword(password);
  const partnerId = await referralPartnerFor(email, req);

  let user;
  try {
    const inserted = await query(
      `insert into users (email, name, password_hash, referral_partner_id, referred_at)
       values ($1, $2, $3, $4, $5)
       returning id, email, name, dashboard_role, onboarded_at, created_at`,
      [email, name, passwordHash, partnerId, partnerId ? new Date() : null],
    );
    user = publicUser(inserted.rows[0]);
  } catch (error) {
    if (error?.code === "23505") {
      throw new HttpError(409, "An account with that email already exists.");
    }
    throw error;
  }

  await issueSession(user.id, req, res);
  await sendWelcomeEmail(user).catch((error) => {
    console.error("[jotbox-auth] welcome email failed", error instanceof Error ? error.message : error);
  });
  sendJson(res, 201, { user });
}

export async function handleLogin(req, res) {
  requireMethod(req, ["POST"]);
  assertSameOrigin(req);
  const parsed = loginSchema.safeParse(await readJson(req, 20_000));
  if (!parsed.success) throw new HttpError(400, validationMessage(parsed));

  const { email, password } = parsed.data;
  const key = `${clientIp(req)}|${email}`;
  const failures = await countAttempts("login", key, 15);
  if (failures >= 10) {
    throw new HttpError(429, "Too many sign-in attempts. Try again in a few minutes.");
  }

  const found = await query(
    "select id, email, name, password_hash, dashboard_role, onboarded_at, created_at from users where email = $1 limit 1",
    [email],
  );
  const row = found.rows[0];
  if (row && !row.password_hash) {
    throw new HttpError(401, "This account signs in with Google. Continue with Google.");
  }
  const valid = row ? await verifyPassword(password, row.password_hash) : false;

  if (!row || !valid) {
    await recordAttempt("login", key);
    throw new HttpError(401, "Email or password is incorrect.");
  }

  await clearAttempts("login", key);
  await issueSession(row.id, req, res);
  sendJson(res, 200, { user: publicUser(row) });
}

export async function handleAuthProviders(req, res) {
  requireMethod(req, ["GET"]);
  sendJson(res, 200, { google: googleAuthConfigured() });
}

export async function handleGoogleStart(req, res) {
  requireMethod(req, ["GET"]);
  const url = new URL(req.url || "/", "http://localhost");
  const next = safeNextPath(url.searchParams.get("next"));
  if (!googleAuthConfigured()) {
    googleErrorRedirect(res, "google_unavailable", next);
    return;
  }
  const state = token();
  res.setHeader("Set-Cookie", oauthCookie(req, encodeOauthState({ state, next }), OAUTH_STATE_MINUTES * 60));
  res.statusCode = 302;
  res.setHeader("Location", buildGoogleAuthUrl({ origin: authOrigin(req), state }));
  res.end();
}

export async function handleGoogleCallback(req, res) {
  requireMethod(req, ["GET"]);
  const url = new URL(req.url || "/", "http://localhost");
  const stored = readOauthState(parseCookies(req)[OAUTH_COOKIE]);
  const next = stored?.next || "/app";
  const fail = (code) => {
    res.setHeader("Set-Cookie", oauthCookie(req, "", 0));
    googleErrorRedirect(res, code, next);
  };

  res.setHeader("Set-Cookie", oauthCookie(req, "", 0));

  if (!googleAuthConfigured()) return fail("google_unavailable");
  if (url.searchParams.get("error")) return fail("google_denied");
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code || !stored || !stateMatches(stored.state, state)) return fail("google_state");

  try {
    const accessToken = await exchangeGoogleCode(code, authOrigin(req));
    const profile = await googleProfile(accessToken);
    if (!profile.emailVerified) return fail("google_email");
    const row = await userForGoogle(profile, req);
    await issueSession(row.id, req, res);
    res.statusCode = 302;
    res.setHeader("Location", next);
    res.end();
  } catch (error) {
    console.error("[jotbox-auth] google sign-in failed", error instanceof Error ? error.message : error);
    return fail(error?.status === 409 ? "google_conflict" : "google_failed");
  }
}

export async function handleLogout(req, res) {
  requireMethod(req, ["POST"]);
  assertSameOrigin(req);
  const raw = parseCookies(req)[COOKIE];
  if (raw) {
    await query("delete from auth_sessions where token_hash = $1", [tokenHash(raw)]);
  }
  res.setHeader(
    "Set-Cookie",
    serializeCookie(COOKIE, "", {
      maxAge: 0,
      secure: isSecureRequest(req),
      sameSite: "Lax",
      path: "/",
    }),
  );
  res.statusCode = 204;
  res.end();
}

export async function handleMe(req, res) {
  requireMethod(req, ["GET"]);
  const session = await currentSession(req);
  if (!session) {
    sendJson(res, 200, { user: null });
    return;
  }
  sendJson(res, 200, { user: session.user });
}

export async function handleUpdateProfile(req, res) {
  requireMethod(req, ["POST"]);
  assertSameOrigin(req);
  const session = await requireSession(req);
  const parsed = profileSchema.safeParse(await readJson(req, 2_000));
  if (!parsed.success) {
    throw new HttpError(400, "Choose how you use JotBox.");
  }

  const updated = await query(
    `update users
        set dashboard_role = $2,
            onboarded_at = coalesce(onboarded_at, now()),
            updated_at = now()
      where id = $1
      returning id, email, name, dashboard_role, onboarded_at, created_at`,
    [session.user.id, parsed.data.role],
  );
  sendJson(res, 200, { user: publicUser(updated.rows[0]) });
}

export async function handleForgotPassword(req, res) {
  requireMethod(req, ["POST"]);
  assertSameOrigin(req);
  const parsed = forgotSchema.safeParse(await readJson(req, 20_000));
  if (!parsed.success) throw new HttpError(400, validationMessage(parsed));

  const { email } = parsed.data;
  const ip = clientIp(req);
  const ipAttempts = await countAttempts("forgot_ip", ip, 60);
  if (ipAttempts >= 20) throw new HttpError(429, "Too many reset requests. Try again in an hour.");
  await recordAttempt("forgot_ip", ip);

  const emailAttempts = await countAttempts("forgot_email", email, 60);
  const found = await query("select id, email, name from users where email = $1 limit 1", [email]);
  const user = found.rows[0];
  if (user && emailAttempts < 5) {
    await recordAttempt("forgot_email", email);
    await query("update password_resets set used_at = now() where user_id = $1 and used_at is null", [user.id]);
    const raw = token();
    await query(
      `insert into password_resets (user_id, token_hash, expires_at)
       values ($1, $2, now() + ($3::int * interval '1 minute'))`,
      [user.id, tokenHash(raw), RESET_MINUTES],
    );
    const link = appUrlFor(`/reset-password?token=${encodeURIComponent(raw)}`);
    await sendPasswordResetEmail(user, link, RESET_MINUTES).catch((error) => {
      console.error("[jotbox-auth] reset email failed", error instanceof Error ? error.message : error);
    });
    await query("delete from password_resets where expires_at < now() - interval '7 days'");
  }

  sendJson(res, 200, {
    message: "If that email has a JotBox account, a reset link is on its way.",
  });
}

export async function handleResetPassword(req, res) {
  requireMethod(req, ["POST"]);
  assertSameOrigin(req);
  const parsed = resetSchema.safeParse(await readJson(req, 20_000));
  if (!parsed.success) throw new HttpError(400, validationMessage(parsed));

  const found = await query(
    `select r.id as reset_id, u.id, u.email, u.name
       from password_resets r
       join users u on u.id = r.user_id
      where r.token_hash = $1
        and r.used_at is null
        and r.expires_at > now()
      limit 1`,
    [tokenHash(parsed.data.token)],
  );
  const row = found.rows[0];
  if (!row) {
    throw new HttpError(400, "This reset link has expired or was already used. Ask for a new one.");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  await query("update users set password_hash = $2, updated_at = now() where id = $1", [row.id, passwordHash]);
  await query("update password_resets set used_at = now() where id = $1", [row.reset_id]);
  await query("delete from auth_sessions where user_id = $1", [row.id]);
  await sendPasswordChangedEmail(row).catch((error) => {
    console.error("[jotbox-auth] password changed email failed", error instanceof Error ? error.message : error);
  });

  sendJson(res, 200, {
    message: "Your password is changed. Sign in with the new one.",
  });
}
