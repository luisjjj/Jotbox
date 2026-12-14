import type { Session, SessionKind, SessionNotes, TranscriptLine } from "./types";
import type { SpeakerMatch } from "./speakers";
import type { DashboardRole } from "./roles";

export interface CloudUser {
  id: string;
  email: string;
  name: string;
  role: DashboardRole | null;
  onboardedAt?: number | null;
  createdAt?: number;
}

export type OrgRole = "owner" | "admin" | "manager" | "member";
export type CaptureVisibility = "private" | "department" | "organisation";
export type CaptureSensitivity = "standard" | "confidential";

export type ReportLanguage = "ha" | "ig" | "yo" | "pcm";

export interface TranslatedReport {
  title: string;
  summary: string;
  highlights: string[];
  decisions: string[];
  blockers: string[];
  actions: { text: string; owner: string; due: string }[];
  followUps: { to: string; subject: string; body: string }[];
  sections: { heading: string; bullets: string[] }[];
}

export interface TranslationResult extends TranslatedReport {
  provider: string;
}

export type BillingPlanStatus = "active" | "attention" | "non-renewing" | "cancelled" | "completed";

export interface EnterpriseInvite {
  company: string;
  contactEmail: string;
  contactName: string;
  seats: number;
  priceUsd: number;
  notes: string;
  checklist: Record<string, boolean>;
  accepted: boolean;
  acceptedAt: number | null;
  openedAt: number | null;
  createdAt: number;
  expiresAt: number;
  signedInEmail: string | null;
}

export interface PartnerReferral {
  email: string;
  joinedAt: number;
  status: string;
  payments: number;
  grossKobo: number;
  commissionKobo: number;
  lastPaidAt: number | null;
}

export interface PartnerPayment {
  reference: string;
  amountKobo: number;
  commissionKobo: number;
  currency: string;
  paidAt: number;
  email: string;
}

export interface PartnerPayout {
  id: string;
  amountKobo: number;
  currency: string;
  paidAt: number;
  note: string;
}

export interface PartnerDashboard {
  partner: { name: string; slug: string; commissionPercent: number; link: string };
  stats: {
    currency: string;
    signups: number;
    paying: number;
    active: number;
    grossKobo: number;
    commissionKobo: number;
    paidOutKobo: number;
    balanceKobo: number;
  };
  referrals: PartnerReferral[];
  payments: PartnerPayment[];
  payouts: PartnerPayout[];
}

export type IntegrationProvider = "google" | "gmail" | "outlook" | "jira";
export interface IntegrationProviderStatus {
  provider: IntegrationProvider;
  label: string;
  configured: boolean;
  connected: boolean;
  accountLabel: string;
  siteName: string;
  connectedAt: number | null;
  needsReconnect: boolean;
  scopes: string;
}

export interface IntegrationsStatus {
  pro: boolean;
  encryptionReady: boolean;
  providers: IntegrationProviderStatus[];
}

export interface CalendarEvent {
  id: string;
  provider: "google" | "outlook";
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  attendees: string[];
  joinUrl: string | null;
  webUrl: string | null;
  description: string;
}

export interface CalendarFeed {
  connected: boolean;
  events: CalendarEvent[];
  warnings: { provider: IntegrationProvider; label: string; message: string }[];
  window: { start: number; end: number; days: number };
}

export interface JiraProject {
  id: string;
  key: string;
  name: string;
}

export interface JiraProjectList {
  site: { name: string; url: string };
  projects: JiraProject[];
  issueTypes: string[];
}

export interface JiraHandoffLink {
  actionId: string;
  key: string;
  url: string;
  createdAt?: number;
}

export interface JiraHandoffResult {
  created: JiraHandoffLink[];
  existing: JiraHandoffLink[];
  failed: { actionId: string; message: string }[];
  site: { name: string; url: string };
}

export interface BillingTierPrice {
  usd: number;
  naira: number;
  yearly: { usd: number; naira: number };
}

export interface BillingCustomLadderStep {
  fromMinutes: number;
  perMinuteNaira: number;
}

export interface BillingPack {
  key: string;
  label: string;
  minutes: number;
  naira: number;
  amountKobo: number;
  usd: number;
  perMinuteNaira: number;
}

export interface BillingPricing {
  usd: number;
  naira: number;
  ngnPerUsd: number;
  currency: string;
  interval: string;
  starter: BillingTierPrice;
  power: BillingTierPrice;
  power_max: BillingTierPrice;
  yearlyMonths: number;
  packs: BillingPack[];
  custom: {
    minMinutes: number;
    maxMinutes: number;
    ladder: BillingCustomLadderStep[];
  };
}

export interface BillingSubscription {
  planKey: string;
  status: BillingPlanStatus;
  currency: string;
  amount: number;
  interval: string;
  nextPaymentAt: number | null;
  periodEnd: number | null;
  startedAt: number | null;
  cancelledAt: number | null;
  reconciledAt: number | null;
}

export type Plan = "free" | "starter" | "power" | "power_max" | "pro" | "enterprise";
export type PurchasePlan = "starter" | "power" | "power_max";
export type BillingInterval = "monthly" | "annually";
export type BillingMode = "free" | "monthly" | "payg" | "enterprise";

export interface BillingWallet {
  balanceSeconds: number;
  creditedSeconds: number;
}

export interface BillingUsage {
  unlimited: boolean;
  usedSeconds: number;
  limitSeconds: number | null;
  remainingSeconds: number | null;
  periodStart: number | null;
  periodEnd: number | null;
}

export interface BillingQuota {
  mode: BillingMode;
  pooled: boolean;
  orgId: string | null;
  limitSeconds: number | null;
  reservedSeconds: number;
  availableSeconds: number | null;
  capacitySeconds: number | null;
  planRemainingSeconds: number;
  walletSeconds: number;
  exhausted: boolean;
}

export interface BillingStatus {
  configured: boolean;
  plan: Plan;
  mode: BillingMode;
  subscription: BillingSubscription | null;
  pricing: BillingPricing;
  wallet: BillingWallet | null;
  usage: BillingUsage;
  quota?: BillingQuota;
  payment?: string;
  minutes?: number;
}

export interface CheckoutSession {
  authorizationUrl: string;
  reference: string;
  planKey: PurchasePlan;
  interval?: BillingInterval;
  pricing: BillingPricing;
}

export interface MinuteCheckoutSession {
  authorizationUrl: string;
  reference: string;
  packKey: string;
  pricing: BillingPricing;
}

export interface Organisation {
  id: string;
  name: string;
  role: OrgRole;
  departmentId: string | null;
  departmentName?: string | null;
  retentionDays: number;
  memberCount: number;
  departmentCount: number;
  captureCount: number;
  createdAt: number;
}

export interface OrgDepartment {
  id: string;
  name: string;
  memberCount: number;
  createdAt: number;
}

export interface OrgMember {
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
  departmentId: string | null;
  departmentName: string | null;
  joinedAt: number;
}

export interface OrgShare {
  id: string;
  title: string;
  kind: "meeting" | "seminar" | "lecture" | "voice";
  visibility: CaptureVisibility;
  sensitivity: CaptureSensitivity;
  departmentId: string | null;
  departmentName: string | null;
  createdAt: number;
  grantUserIds: string[];
}

export interface OrgAuditEvent {
  id: number;
  action: string;
  metadata: Record<string, unknown>;
  captureId: string | null;
  actorName: string;
  actorEmail: string;
  createdAt: number;
}

export interface OrgDetail {
  org: {
    id: string;
    name: string;
    role: OrgRole;
    departmentId: string | null;
    retentionDays: number;
    createdAt: number;
    memberCount: number;
    departmentCount: number;
    captureCount: number;
  };
  departments: OrgDepartment[];
  members: OrgMember[];
  shares: OrgShare[];
  audit: OrgAuditEvent[];
}

export type StudyItemKind = "note" | "quiz" | "cards";
export type StudyPlan = "free" | "starter" | "power" | "power_max" | "pro" | "enterprise";

export interface StudyQuestion {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

export interface StudyCard {
  front: string;
  back: string;
}

export type StudyPayload =
  | { kind: "note"; notes: SessionNotes }
  | { kind: "quiz"; questions: StudyQuestion[] }
  | { kind: "cards"; cards: StudyCard[] };

export interface StudyGroup {
  id: string;
  name: string;
  code: string;
  createdAt: number;
  memberCount: number;
  itemCount: number;
  lastItemAt: number | null;
  isOwner: boolean;
}

export interface StudyItemSummary {
  id: string;
  groupId: string;
  groupName: string;
  kind: StudyItemKind;
  title: string;
  sourceKind: SessionKind;
  authorName: string;
  createdAt: number;
  canDelete: boolean;
}

export interface StudyItem extends StudyItemSummary {
  payload: StudyPayload;
}

export interface StudyQuota {
  plan: StudyPlan;
  limit: number | null;
  used: number;
  remaining: number | null;
}

export interface StudyOverview {
  groups: StudyGroup[];
  items: StudyItemSummary[];
  quota: StudyQuota;
}

export interface StudyGroupDetail {
  group: StudyGroup;
  members: { id: string; name: string; joinedAt: number }[];
  items: StudyItemSummary[];
  quota: StudyQuota;
}

export interface MemorySource {  id: string;
  title: string;
  kind: string;
  date: string;
  department: string | null;
  sensitivity: CaptureSensitivity;
  owner: string;
  document?: boolean;
}

export interface MemoryCitation {
  id: string;
  captureId: string;
  title: string;
  date: string;
  speaker: string;
  startSec: number;
  excerpt: string;
  href: string;
  document?: boolean;
}

export interface OrgDocument {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  bytes: number;
  chars: number;
  date: string;
  owner: string;
  ownerId: string;
}

export interface OrgGlossaryTerm {
  id: string;
  term: string;
  weight: number;
  createdAt: string;
}

export interface OrgInsight {
  id: string;
  captureId: string;
  text: string;
  owner: string;
  dueDate: string | null;
  title: string;
  date: string;
  department: string | null;
}

export interface QuotaReservation {
  plan: Plan;
  reservedSeconds: number;
  usedSeconds: number;
  limitSeconds: number;
  remainingSeconds: number;
  unlimited: boolean;
  pooled: boolean;
}

export interface StoredAudio {
  stored: boolean;
  key: string;
  bytes: number;
}

export type TranscribeJobStatus = "queued" | "running" | "done" | "failed";

export type TranscribeJobStage = "transcript" | "notes";

export interface TranscribeJobTimings {
  downloadMs?: number;
  transcribeMs?: number;
  notesMs?: number;
  totalMs?: number;
}

export interface SttRouting {
  tier: "free" | "pro" | "enterprise";
  mode: "lecture" | "group";
  provider: string;
  model: string;
  intendedProvider?: string;
  intendedModel?: string;
  diarize: boolean;
  prompt: "none" | "language" | "glossary";
  keyterms: string[];
  costPerHour: number;
  fallback: boolean;
  reason: string;
}

export interface TranscribeJobResult {
  title: string;
  lines: TranscriptLine[];
  notes: NonNullable<Session["notes"]> | null;
  language: string | null;
  routing?: SttRouting | null;
  stage: TranscribeJobStage;
  timings?: TranscribeJobTimings;
}

export interface TranscribeJob {
  id: string;
  status: TranscribeJobStatus;
  result: TranscribeJobResult | null;
  stage: TranscribeJobStage | null;
  timings: TranscribeJobTimings | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface TranscribeJobInput {
  id: string;
  title: string;
  kind: Session["kind"];
  scratch: string;
  participants: string[];
  context?: unknown;
  contentType: string;
  audioKey: string;
  titleIsDefault: boolean;
  tone?: string;
  durationSec?: number;
}

export interface MemoryAnswer {
  answer: string;
  timeline: { date: string; title: string; text: string; sourceIds: string[] }[];
  recorded: { text: string; sourceIds: string[] }[];
  inferences: { text: string; basis: string }[];
  reasonMissing: boolean;
  reasonNote: string;
  sources: MemorySource[];
  citations?: MemoryCitation[];
  suggestions?: OrgInsight[];
  scope: {
    role: OrgRole;
    retentionDays: number;
    considered: number;
    used: number;
    provider: string;
    model: string;
  };
}

export interface MemoryChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface SharedCaptureView {
  id: string;
  title: string;
  kind: Session["kind"];
  status: Session["status"];
  createdAt: number;
  durationSec: number;
  notes: Session["notes"];
  transcript: Session["transcript"];
  visibility: CaptureVisibility;
  sensitivity: CaptureSensitivity;
  departmentId: string | null;
  departmentName: string | null;
  ownerName: string;
  document?: boolean;
}

export interface ShareLink {
  id: string;
  hint: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  views: number;
}

export interface PublicShare {
  id: string;
  title: string;
  kind: Session["kind"];
  status: Session["status"];
  createdAt: number;
  durationSec: number;
  notes: Session["notes"];
  transcript: Session["transcript"];
  participants: NonNullable<Session["participants"]>;
  ownerName: string;
  expiresAt: number | null;
}

export interface ShareInput {
  captureId: string;
  visibility: CaptureVisibility;
  sensitivity: CaptureSensitivity;
  departmentId?: string | null;
  grantUserIds?: string[];
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const AUTH_EXPIRED_EVENT = "jotbox:auth-expired";

function authExpired(path: string) {
  if (typeof window === "undefined") return;
  const route = path.split("?")[0];
  if (
    route === "/api/auth/login" ||
    route === "/api/auth/register" ||
    route === "/api/auth/me" ||
    route === "/api/auth/providers"
  )
    return;
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError("Could not reach JotBox. Check your connection.", 0);
  }

  if (response.status === 401) authExpired(path);

  if (response.status === 204) return undefined as T;
  if (response.status >= 500) {
    const route = path.split("?")[0];
    void import("./posthog").then(({ default: posthog, posthogEnabled }) => {
      if (posthogEnabled) {
        posthog.captureException(new Error(`API ${response.status} ${route}`), {
          source: "api_response",
          path: route,
          status: response.status,
        });
      }
    });
  }

  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    const message =
      response.status >= 500
        ? "JotBox could not complete that. Try again in a moment."
        : (data?.error ?? "The request could not be completed.");
    throw new ApiError(message, response.status);
  }
  return data as T;
}

const UPLOAD_ATTEMPTS = 3;
const UPLOAD_TIMEOUT_MS = 180_000;
// Vercel rejects bodies over 4.5 MB before the function runs, so only small
// recordings can use the proxy fallback.
const PROXY_UPLOAD_LIMIT = 3_500_000;
// A stalled fetch can sit for minutes before the browser gives up, which is
// what made a one minute recording feel like three. Sign, register and job
// calls answer quickly, so they get their own short leash.
const SIGN_TIMEOUT_MS = 20_000;
const SAVE_TIMEOUT_MS = 30_000;
const JOB_TIMEOUT_MS = 20_000;

// A long recording sent from a slow phone link needs more time than a short
// one. 40 KB/s is a bad but real mobile uplink; the 40 minute ceiling leaves
// room for a two hour recording on it without letting a dead transfer hang.
function storageTimeout(size: number) {
  return Math.min(40 * 60_000, Math.max(120_000, Math.round((size / 40_000) * 1000) + 60_000));
}

function wait(ms: number) {
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms));
}

// Retries idempotent calls through a dropped connection or a 5xx. A refusal
// the server meant (4xx) is passed straight back.
export async function retrying<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (error instanceof ApiError && error.status > 0 && error.status < 500) throw error;
      if (attempt < attempts) await wait(500 * attempt * attempt);
    }
  }
  throw lastError;
}

async function upload<T>(
  path: string,
  blob: Blob,
  fallback = "The file could not be uploaded.",
  options: { contentType?: string; headers?: Record<string, string> } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": options.contentType || blob.type || "application/octet-stream",
        ...(options.headers ?? {}),
      },
      body: blob,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError("Could not reach JotBox. Check your connection.", 0);
  }
  if (response.status === 401) authExpired(path);
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    const message =
      response.status >= 500
        ? "JotBox could not complete that. Try again in a moment."
        : (data?.error ?? fallback);
    throw new ApiError(message, response.status);
  }
  return data as T;
}

async function putToStorage(url: string, blob: Blob, contentType: string) {
  let lastError: Error | null = null;
  const timeout = storageTimeout(blob.size);
  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt += 1) {
    try {
      const put = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: blob,
        signal: AbortSignal.timeout(timeout),
      });
      if (put.ok) return;
      // A refused signature or permission will not improve on a retry.
      if (put.status === 401 || put.status === 403) {
        throw new ApiError("The recording could not be uploaded.", put.status);
      }
      lastError = new ApiError("The recording could not be uploaded.", put.status);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) throw error;
      lastError = error instanceof Error ? error : new Error("Upload failed.");
    }
    if (attempt < UPLOAD_ATTEMPTS) await wait(400 * attempt * attempt);
  }
  throw new ApiError(
    lastError?.message === "The recording could not be uploaded."
      ? lastError.message
      : "The recording could not be uploaded. Check your connection and try again.",
    0,
  );
}

export const api = {
  me: () => request<{ user: CloudUser | null }>("/api/auth/me"),
  authProviders: () => request<{ google: boolean }>("/api/auth/providers"),
  login: (input: { email: string; password: string }) =>
    request<{ user: CloudUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  register: (input: { name: string; email: string; password: string }) =>
    request<{ user: CloudUser }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateProfile: (role: DashboardRole) =>
    request<{ user: CloudUser }>("/api/auth/profile", {
      method: "POST",
      body: JSON.stringify({ role }),
    }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  forgotPassword: (email: string) =>
    request<{ message: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPassword: (input: { token: string; password: string }) =>
    request<{ message: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  getOnboarding: (token: string) =>
    request<{ invite: EnterpriseInvite }>(`/api/onboarding/${encodeURIComponent(token)}`),
  checkOnboardingStep: (token: string, step: string, done: boolean) =>
    request<{ checklist: Record<string, boolean> }>("/api/onboarding", {
      method: "POST",
      body: JSON.stringify({ token, action: "check", step, done }),
    }),
  acceptOnboarding: (token: string) =>
    request<{ accepted: boolean; acceptedAt: number; acceptedByEmail: string | null }>("/api/onboarding", {
      method: "POST",
      body: JSON.stringify({ token, action: "accept" }),
    }),
  listCaptures: async () => (await request<{ sessions: Session[] }>("/api/captures")).sessions,
  saveCapture: (session: Session) =>
    request<{ id: string }>("/api/captures", {
      method: "POST",
      body: JSON.stringify({ session }),
      signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
    }),
  deleteCapture: (id: string) =>
    request<void>(`/api/captures?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(SIGN_TIMEOUT_MS),
    }),
  reserveQuota: (id: string, seconds: number) =>
    request<QuotaReservation>("/api/captures?action=reserve", {
      method: "POST",
      body: JSON.stringify({ id, seconds }),
      signal: AbortSignal.timeout(SIGN_TIMEOUT_MS),
    }),
  releaseQuota: (id: string) =>
    request<{ released: boolean }>("/api/captures?action=release", {
      method: "POST",
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(SIGN_TIMEOUT_MS),
    }),
  uploadCaptureAudio: async (id: string, blob: Blob): Promise<StoredAudio> => {
    const contentType = (blob.type || "audio/webm").split(";")[0].trim();
    // Large recordings cannot pass through a serverless body, so the browser
    // uploads straight to storage with a signed PUT and retries a dropped
    // transfer. Small recordings can still fall back to the proxy.
    const sign = () =>
      retrying(() =>
        request<{ key: string; url: string; expiresAt: number }>(
          `/api/captures?action=audio-upload&id=${encodeURIComponent(id)}&contentType=${encodeURIComponent(contentType)}`,
          { signal: AbortSignal.timeout(SIGN_TIMEOUT_MS) },
        ),
      );
    try {
      let signed = await sign();
      try {
        await putToStorage(signed.url, blob, contentType);
      } catch (error) {
        // A signed link can go stale while a long upload waits on a weak
        // link. One fresh signature keeps the recording from failing.
        if (!(error instanceof ApiError && error.status === 403)) throw error;
        signed = await sign();
        await putToStorage(signed.url, blob, contentType);
      }
      // The object is already in storage, so only the record can fail here.
      return await retrying(() =>
        request<StoredAudio>("/api/captures?action=audio-register", {
          method: "POST",
          body: JSON.stringify({ id, key: signed.key, contentType }),
          signal: AbortSignal.timeout(SIGN_TIMEOUT_MS),
        }),
      );
    } catch (error) {
      if (blob.size > PROXY_UPLOAD_LIMIT) {
        throw error instanceof ApiError
          ? error
          : new ApiError("The recording could not be uploaded. Check your connection and try again.", 0);
      }
    }
    return upload<StoredAudio>(`/api/captures?action=audio&id=${encodeURIComponent(id)}`, blob, "The audio could not be uploaded.");
  },
  getCaptureAudioUrl: (id: string) =>
    request<{ url: string; expiresAt: number }>(`/api/captures?action=audio&id=${encodeURIComponent(id)}`),
  deleteCaptureAudio: (id: string) =>
    request<{ deleted: boolean }>(`/api/captures?action=audio&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  startTranscribeJob: (input: TranscribeJobInput) =>
    request<{ job: TranscribeJob }>("/api/transcribe?action=job", {
      method: "POST",
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(SIGN_TIMEOUT_MS),
    }),
  getTranscribeJob: async (id: string) =>
    (
      await request<{ job: TranscribeJob }>(
        `/api/transcribe?action=job&id=${encodeURIComponent(id)}`,
        { signal: AbortSignal.timeout(JOB_TIMEOUT_MS) },
      )
    ).job,
  getCaptureJob: async (captureId: string) =>
    (
      await request<{ job: TranscribeJob | null }>(
        `/api/transcribe?action=job&capture=${encodeURIComponent(captureId)}`,
        { signal: AbortSignal.timeout(JOB_TIMEOUT_MS) },
      )
    ).job,
  listOrgs: async () => (await request<{ orgs: Organisation[] }>("/api/orgs")).orgs,
  createOrg: async (name: string) =>
    (await request<{ org: Organisation }>("/api/orgs", { method: "POST", body: JSON.stringify({ name }) })).org,
  getOrg: (id: string) => request<OrgDetail>(`/api/orgs/${encodeURIComponent(id)}`),
  updateOrg: (id: string, input: { name?: string; retentionDays?: number }) =>
    request<{ org: Organisation }>(`/api/orgs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  createDepartment: (orgId: string, name: string) =>
    request<{ department: OrgDepartment }>(`/api/orgs/${encodeURIComponent(orgId)}/departments`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  addMember: (orgId: string, input: { email: string; role: OrgRole; departmentId?: string | null }) =>
    request<{ member: OrgMember }>(`/api/orgs/${encodeURIComponent(orgId)}/members`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateMember: (orgId: string, userId: string, input: { role?: OrgRole; departmentId?: string | null }) =>
    request<{ member: OrgMember }>(
      `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  removeMember: (orgId: string, userId: string) =>
    request<void>(`/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`, {
      method: "DELETE",
    }),
  shareCapture: (orgId: string, input: ShareInput) =>
    request<{ share: OrgShare }>(`/api/orgs/${encodeURIComponent(orgId)}/captures`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  unshareCapture: (orgId: string, captureId: string) =>
    request<void>(
      `/api/orgs/${encodeURIComponent(orgId)}/captures/${encodeURIComponent(captureId)}`,
      { method: "DELETE" },
    ),
  getSharedCapture: (orgId: string, captureId: string) =>
    request<{ capture: SharedCaptureView }>(
      `/api/orgs/${encodeURIComponent(orgId)}/captures/${encodeURIComponent(captureId)}`,
    ),
  listOrgDocuments: (orgId: string) =>
    request<{ documents: OrgDocument[]; canUpload: boolean }>(
      `/api/orgs/${encodeURIComponent(orgId)}/documents`,
    ),
  uploadOrgDocument: async (orgId: string, file: File) =>
    (
      await upload<{ document: OrgDocument }>(
        `/api/orgs/${encodeURIComponent(orgId)}/documents?filename=${encodeURIComponent(file.name)}`,
        file,
        "That document could not be uploaded.",
        {
          // Raw bytes keep Vercel from parsing text bodies into strings, which
          // left the server with an empty stream. The type rides in a header.
          contentType: "application/octet-stream",
          headers: {
            "x-file-name": encodeURIComponent(file.name),
            ...(file.type ? { "x-file-type": file.type } : {}),
          },
        },
      )
    ).document,
  deleteOrgDocument: (orgId: string, documentId: string) =>
    request<void>(
      `/api/orgs/${encodeURIComponent(orgId)}/documents/${encodeURIComponent(documentId)}`,
      { method: "DELETE" },
    ),
  listOrgGlossary: (orgId: string) =>
    request<{ terms: OrgGlossaryTerm[]; canManage: boolean }>(
      `/api/orgs/${encodeURIComponent(orgId)}/glossary`,
    ),
  addOrgGlossaryTerm: async (orgId: string, term: string) =>
    (
      await request<{ term: OrgGlossaryTerm }>(`/api/orgs/${encodeURIComponent(orgId)}/glossary`, {
        method: "POST",
        body: JSON.stringify({ term }),
      })
    ).term,
  deleteOrgGlossaryTerm: (orgId: string, termId: string) =>
    request<void>(`/api/orgs/${encodeURIComponent(orgId)}/glossary/${encodeURIComponent(termId)}`, {
      method: "DELETE",
    }),
  listOrgInsights: async (orgId: string) =>
    (await request<{ insights: OrgInsight[] }>(`/api/orgs/${encodeURIComponent(orgId)}/insights`)).insights,
  getAudit: async (orgId: string) =>
    (await request<{ audit: OrgAuditEvent[] }>(`/api/orgs/${encodeURIComponent(orgId)}/audit`)).audit,
  queryMemory: (orgId: string, question: string, history: MemoryChatTurn[] = []) =>
    request<MemoryAnswer>(`/api/orgs/${encodeURIComponent(orgId)}/memory`, {
      method: "POST",
      body: JSON.stringify({ question, history }),
    }),
  studyOverview: () => request<StudyOverview>("/api/orgs/study"),
  createStudyGroup: async (name: string) =>
    (
      await request<{ group: StudyGroup }>("/api/orgs/study/groups", {
        method: "POST",
        body: JSON.stringify({ name }),
      })
    ).group,
  joinStudyGroup: async (code: string) =>
    (
      await request<{ group: StudyGroup }>("/api/orgs/study/join", {
        method: "POST",
        body: JSON.stringify({ code }),
      })
    ).group,
  getStudyGroup: (id: string) => request<StudyGroupDetail>(`/api/orgs/study/groups/${encodeURIComponent(id)}`),
  leaveStudyGroup: (id: string) =>
    request<{ left: boolean }>(`/api/orgs/study/groups/${encodeURIComponent(id)}`, { method: "DELETE" }),
  shareStudyNote: async (groupId: string, captureId: string) =>
    (
      await request<{ item: StudyItem }>(`/api/orgs/study/groups/${encodeURIComponent(groupId)}/items`, {
        method: "POST",
        body: JSON.stringify({ captureId }),
      })
    ).item,
  generateStudySet: (groupId: string, captureId: string, kind: "quiz" | "cards") =>
    request<{ item: StudyItem; quota: StudyQuota }>(
      `/api/orgs/study/groups/${encodeURIComponent(groupId)}/generate`,
      { method: "POST", body: JSON.stringify({ captureId, kind }) },
    ),
  getStudyItem: async (id: string) =>
    (await request<{ item: StudyItem }>(`/api/orgs/study/items/${encodeURIComponent(id)}`)).item,
  deleteStudyItem: (id: string) =>
    request<{ deleted: boolean }>(`/api/orgs/study/items/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listShareLinks: async (captureId: string) =>
    (
      await request<{ links: ShareLink[] }>(
        `/api/share?captureId=${encodeURIComponent(captureId)}`,
      )
    ).links,
  createShareLink: (captureId: string, days: number) =>
    request<{ link: ShareLink; token: string; url: string }>("/api/share", {
      method: "POST",
      body: JSON.stringify({ captureId, days }),
    }),
  revokeShareLink: (id: string) =>
    request<{ id: string }>(`/api/share?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  getPublicShare: (token: string) =>
    request<{ capture: PublicShare }>(`/api/share?token=${encodeURIComponent(token)}`),
  getPartnerDashboard: (token: string) =>
    request<PartnerDashboard>(`/api/referrals/${encodeURIComponent(token)}`),
  billingStatus: () => request<BillingStatus>("/api/billing"),
  reconcileBilling: () => request<BillingStatus>("/api/billing?action=reconcile"),
  startCheckout: (tier: PurchasePlan = "starter", interval: BillingInterval = "monthly") =>
    request<CheckoutSession>("/api/billing?action=checkout", {
      method: "POST",
      headers: { "Idempotency-Key": `checkout:${tier}:${interval}:${crypto.randomUUID()}` },
      body: JSON.stringify({ tier, interval }),
    }),
  verifyCheckout: (reference: string) =>
    request<BillingStatus>("/api/billing?action=verify", {
      method: "POST",
      body: JSON.stringify({ reference }),
    }),
  startMinutesCheckout: (pack: string | { minutes: number }) => {
    const key = typeof pack === "string" ? pack : `custom-${pack.minutes}`;
    return request<MinuteCheckoutSession>("/api/billing?action=minutes", {
      method: "POST",
      headers: { "Idempotency-Key": `minutes:${key}:${crypto.randomUUID()}` },
      body: JSON.stringify(typeof pack === "string" ? { pack } : { minutes: pack.minutes }),
    });
  },
  cancelSubscription: () =>
    request<BillingStatus>("/api/billing?action=cancel", { method: "POST" }),
  integrations: () => request<IntegrationsStatus>("/api/integrations"),
  connectIntegration: (provider: IntegrationProvider) =>
    request<{ authUrl: string }>("/api/integrations?action=connect", {
      method: "POST",
      body: JSON.stringify({ provider }),
    }),
  disconnectIntegration: (provider: IntegrationProvider) =>
    request<IntegrationsStatus>("/api/integrations?action=disconnect", {
      method: "POST",
      body: JSON.stringify({ provider }),
    }),
  calendarUpcoming: (days = 7) =>
    request<CalendarFeed>(`/api/integrations?action=calendar&days=${days}`),
  sendFollowUpEmail: (input: { sessionId: string; to: string[]; subject: string; text: string }) =>
    request<{ id: string; threadId: string; to: string[] }>("/api/integrations?action=gmail-send", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  jiraProjects: () => request<JiraProjectList>("/api/integrations?action=jira-projects"),
  jiraHandoff: (input: {
    sessionId: string;
    actionIds: string[];
    projectKey: string;
    issueType: string;
    includeContext: boolean;
  }) =>
    request<JiraHandoffResult>("/api/integrations?action=jira-handoff", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  sessionHandoffs: async (sessionId: string) =>
    (
      await request<{ handoffs: JiraHandoffLink[] }>(
        `/api/integrations?action=handoffs&sessionId=${encodeURIComponent(sessionId)}`,
      )
    ).handoffs,
  suggestSpeakers: (input: {
    title: string;
    kind: Session["kind"];
    participants: string[];
    transcript: TranscriptLine[];
  }) =>
    request<{ matches: SpeakerMatch[] }>("/api/assist", {
      method: "POST",
      body: JSON.stringify({ mode: "names", ...input }),
    }),
  translateReport: (language: ReportLanguage, report: TranslatedReport) =>
    request<TranslationResult>("/api/enhance", {
      method: "POST",
      body: JSON.stringify({ mode: "translate", language, report }),
    }),
};
