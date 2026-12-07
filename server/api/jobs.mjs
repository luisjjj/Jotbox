import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { enhanceSession, sanitizeSttContext, transcribeAudio } from "./ai.mjs";
import { requireSession } from "./auth.mjs";
import { planForUser } from "./billing.mjs";
import { glossaryForUser } from "./org-glossary.mjs";
import { query } from "./pg.mjs";
import { audioKeyFor, artifactKeyFor, getArtifact, getAudio, presignAudio, putArtifact, storageConfigured } from "./storage.mjs";
import { refineLines, transcriptUnchanged } from "./refine.mjs";
import { HttpError, assertSameOrigin, publicOrigin, readJson, requireMethod, sendJson } from "./http.mjs";

/**
 * Background note jobs.
 *
 * The client gets a job id as soon as the audio is stored, then polls while it
 * moves to the session page. On Vercel the work is handed to `waitUntil`. On a
 * host without it, the first poll claims and runs the job, so the feature does
 * not depend on an external queue service.
 *
 * A reading can outlive the app: the tab can close, the phone can sleep, and
 * the function that started the job can be cut off at its time limit. Two
 * things keep the work moving without the client:
 *
 * 1. A signed self-dispatch wakes a fresh function with a full time budget when
 *    the notes pass has to follow the transcript in a second invocation.
 * 2. Long recordings also start a small watchdog chain that checks the job and
 *    starts a worker whenever the current invocation stopped without finishing.
 */

const STALE_RUNNING_MINUTES = 6;
// The function has 300 seconds. Once speech has eaten this much of it, the
// notes pass moves to a fresh invocation instead of racing the timeout with
// words that are already saved.
const NOTES_HANDOFF_MS = 150_000;
// Watchdogs cost one sleeping invocation, so only recordings long enough to
// outlast a single function get one.
const WATCHDOG_MIN_SECONDS = 240;
const WATCHDOG_SLEEP_MAX_MS = 120_000;
const WATCHDOG_GAP_MS = 90_000;
const WATCHDOG_MAX_HOPS = 40;
// Leave the worker most of a fresh invocation instead of the tail of a sleeper.
const WATCHDOG_HANDOFF_SLEEP_MS = 30_000;

export function linesFromWords(words, text) {
  if (!Array.isArray(words) || !words.length) {
    const trimmed = String(text || "").trim();
    return trimmed ? [{ id: randomUUID(), text: trimmed, at: 0, speaker: "Speaker 1" }] : [];
  }
  const lines = [];
  const diarized = words.some((word) => word?.speaker !== undefined);
  let buffer = [];
  const flush = () => {
    if (!buffer.length) return;
    const speaker = buffer[0].speaker;
    const joined = buffer
      .map((word) => word.text)
      .join(" ")
      .replace(/\s+([,.!?;:])/g, "$1")
      .trim();
    if (joined) {
      lines.push({
        id: randomUUID(),
        text: joined,
        at: Number(buffer[0].start) || 0,
        speaker: speaker === undefined ? (diarized ? undefined : "Speaker 1") : `Speaker ${speaker + 1}`,
      });
    }
    buffer = [];
  };
  for (const word of words) {
    const previous = buffer[buffer.length - 1];
    const gap = previous ? Number(word.start) - Number(previous.end) : 0;
    const speakerChanged = previous && word.speaker !== undefined && word.speaker !== previous.speaker;
    const tooLong = buffer.reduce((total, item) => total + item.text.length + 1, 0) > 220;
    if (buffer.length && (speakerChanged || gap > 1.15 || tooLong)) flush();
    buffer.push(word);
  }
  flush();
  return lines;
}

function transcriptForNotes(lines) {
  return lines.map((line) => (line.speaker ? `${line.speaker}: ${line.text}` : line.text)).join("\n");
}

export function jobView(row) {
  return {
    id: row.id,
    status: row.status,
    result: row.result ?? null,
    stage: row.result?.stage ?? null,
    timings: row.result?.timings ?? null,
    error: row.error ?? null,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dispatchSecret() {
  return process.env.JOB_DISPATCH_SECRET || process.env.CRON_SECRET || "";
}

export function dispatchToken(jobId) {
  const secret = dispatchSecret();
  if (!secret) return "";
  return createHmac("sha256", secret).update(`jotbox-job:${jobId}`).digest("hex");
}

export function validDispatchToken(jobId, token) {
  const expected = dispatchToken(jobId);
  if (!expected || !token) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(String(token));
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Starts another function invocation for the same job. The next invocation is
 * signed, so it can run without the person's cookie, and it gets its own full
 * time budget. With no secret or no known origin, it stays a no-op and the
 * client poll remains the fallback.
 */
function selfDispatch(origin, jobId, { wakeAt = 0, hop = 0, worker = false } = {}) {
  if (!origin || !dispatchSecret() || hop > WATCHDOG_MAX_HOPS) return Promise.resolve();
  const params = new URLSearchParams({ action: "job", job: jobId, token: dispatchToken(jobId) });
  if (wakeAt) params.set("wake", String(wakeAt));
  if (hop) params.set("hop", String(hop));
  if (worker) params.set("worker", "1");
  const request = fetch(`${origin.replace(/\/+$/, "")}/api/transcribe?${params}`, {
    headers: { "x-jotbox-dispatch": "1" },
  })
    .then((response) => response.text())
    .catch(() => undefined);
  if (process.env.VERCEL) {
    // Keep this invocation alive until the next one has accepted the handoff.
    return import("@vercel/functions")
      .then(({ waitUntil }) => waitUntil(request))
      .catch(() => undefined);
  }
  return request;
}

function watchdogDelayMs(durationSec) {
  // Scribe has been running around 40 times faster than realtime. Wake a little
  // after that estimate, inside one function's window.
  return Math.min(WATCHDOG_SLEEP_MAX_MS, 20_000 + Math.round((durationSec * 1000) / 30));
}

function startWatchdog(origin, job, wakeAt) {
  const durationSec = Number(job?.payload?.durationSec) || 0;
  if (!origin || durationSec < WATCHDOG_MIN_SECONDS) return;
  void selfDispatch(origin, job.id, {
    wakeAt: wakeAt ?? Date.now() + watchdogDelayMs(durationSec),
    hop: 1,
  });
}

/**
 * One link in the watchdog chain. It never does the heavy work itself after a
 * long sleep: it starts a fresh worker for that, then keeps watching.
 */
async function watchJob(res, { origin, jobId, wakeAt, hop }) {
  const wait = Math.min(Math.max(0, wakeAt - Date.now()), WATCHDOG_SLEEP_MAX_MS);
  if (wait > 0) await sleep(wait);

  const row = await current(jobId);
  if (!row || row.status === "done" || row.status === "failed") {
    sendJson(res, 200, { job: row ? jobView(row) : null });
    return;
  }
  const startedAt = row.started_at ? new Date(row.started_at).getTime() : 0;
  const stale = row.status === "running" && (!startedAt || Date.now() - startedAt > STALE_RUNNING_MINUTES * 60_000);
  let finished = false;
  if (row.status === "queued" || stale) {
    if (wait > WATCHDOG_HANDOFF_SLEEP_MS) {
      // A worker from this invocation would race the function ceiling.
      void selfDispatch(origin, jobId, { hop: hop + 1, worker: true });
    } else {
      const worked = await runJob(jobId, { origin, hop: hop + 1 });
      finished = worked?.status === "done" || worked?.status === "failed";
    }
  }
  if (!finished && hop < WATCHDOG_MAX_HOPS) {
    void selfDispatch(origin, jobId, { wakeAt: Date.now() + WATCHDOG_GAP_MS, hop: hop + 1 });
  }
  const fresh = await current(jobId);
  sendJson(res, 202, { job: fresh ? jobView(fresh) : null });
}

export async function createJob({ userId, captureId, payload, origin = null }) {
  const active = await query(
    `select * from ai_jobs
      where user_id = $1 and capture_id = $2 and kind = 'notes' and status in ('queued', 'running')
      order by created_at desc
      limit 1`,
    [userId, captureId],
  );
  if (active.rows[0]) {
    // The first create already started its watchdog. A retried create must not
    // start a second chain for the same job.
    return jobView(active.rows[0]);
  }

  const result = await query(
    `insert into ai_jobs (user_id, capture_id, kind, payload)
     values ($1, $2, 'notes', $3::jsonb)
     returning *`,
    [userId, captureId, JSON.stringify(payload)],
  );
  const job = result.rows[0];
  // The watchdog starts before the work, so a job keeps moving even when the
  // app is closed and this invocation is cut off.
  startWatchdog(origin, job);
  // Register the background slot before the response goes out, so the work
  // keeps running after this request returns.
  await dispatch(job.id, { origin });
  return jobView(job);
}

async function dispatch(jobId, { origin = null, hop = 0 } = {}) {
  const work = runJob(jobId, { origin, hop }).catch((error) => {
    console.warn("[jotbox-jobs] run failed", jobId, error instanceof Error ? error.message : error);
  });
  if (process.env.VERCEL) {
    try {
      const { waitUntil } = await import("@vercel/functions");
      waitUntil(work);
      return;
    } catch {
      // The poll endpoint claims the job when no background slot exists.
    }
  }
  void work;
}

async function claim(jobId) {
  const result = await query(
    `update ai_jobs
        set status = 'running', attempt = attempt + 1, started_at = now(), updated_at = now()
      where id = $1
        and (status = 'queued'
          or (status = 'running' and started_at < now() - ($2::int * interval '1 minute')))
      returning *`,
    [jobId, STALE_RUNNING_MINUTES],
  );
  return result.rows[0] ?? null;
}

async function current(jobId) {
  const result = await query("select * from ai_jobs where id = $1", [jobId]);
  return result.rows[0] ?? null;
}

/**
 * Hands a finished meeting to the external diarizer. The words travel through
 * storage rather than the job row so polling clients never download them, and
 * the partial unique index keeps one refinement per capture.
 */
export async function queueRefineJob({ userId, captureId, payload }) {
  const inserted = await query(
    `insert into ai_jobs (user_id, capture_id, kind, payload)
     values ($1, $2, 'refine', $3::jsonb)
     on conflict (capture_id) where kind = 'refine' do nothing
     returning id`,
    [userId, captureId, JSON.stringify(payload)],
  );
  if (inserted.rows[0]) return inserted.rows[0].id;
  const existing = await query(
    "select id from ai_jobs where capture_id = $1 and kind = 'refine' limit 1",
    [captureId],
  );
  return existing.rows[0]?.id ?? null;
}

async function finishRefine(jobId, status, { result = null, error = null } = {}) {
  const saved = await query(
    `update ai_jobs
        set status = $2, result = $3::jsonb, error = $4, finished_at = now(), updated_at = now()
      where id = $1
      returning *`,
    [jobId, status, result ? JSON.stringify(result) : null, error ? String(error).slice(0, 1_000) : null],
  );
  return jobView(saved.rows[0]);
}

export async function runJob(jobId, { origin = null, hop = 0 } = {}) {
  const job = await claim(jobId);
  if (!job) {
    const row = await current(jobId);
    return row ? jobView(row) : null;
  }
  const startedAt = Date.now();
  const timings = {};
  try {
    const payload = job.payload || {};
    if (!payload.audioKey) throw new Error("The audio for this job is not stored.");
    const expected = audioKeyFor(job.user_id, job.capture_id, payload.contentType);
    if (payload.audioKey !== expected) throw new Error("The audio key does not match this capture.");

    // A job that was reclaimed after the host dropped it may already have
    // published its words. Reuse them so the recording is never sent through
    // the speech provider twice.
    let lines = Array.isArray(job.result?.lines) ? job.result.lines : [];
    let language = job.result?.language ?? null;
    let routing = job.result?.routing ?? null;
    if (lines.length) {
      timings.transcribeMs = job.result?.timings?.transcribeMs ?? 0;
    } else {
      // Scribe can pull the file from storage itself. Only download it when the
      // provider needs the bytes (or when Scribe has to be skipped).
      let sourceUrl = null;
      try {
        sourceUrl = presignAudio(payload.audioKey, 3600).url;
      } catch {
        sourceUrl = null;
      }
      let audio = null;
      if (!sourceUrl) {
        audio = await getAudio(payload.audioKey);
        timings.downloadMs = Date.now() - startedAt;
      }

      const transcribeStarted = Date.now();
      const transcription = await transcribeAudio({
        buffer: audio?.body ?? null,
        contentType: audio?.contentType || payload.contentType,
        filename: `session.${payload.audioKey.split(".").pop() || "webm"}`,
        context: payload.context ?? null,
        sourceUrl,
        plan: payload.plan ?? "free",
        glossary: Array.isArray(payload.glossary) ? payload.glossary : [],
      });
      timings.transcribeMs = Date.now() - transcribeStarted;
      language = transcription.language ?? null;
      routing = transcription.routing ?? null;

      lines = linesFromWords(transcription.words, transcription.text);
      if (!lines.length) throw new Error("JotBox could not hear enough words in that recording.");

      // Publish the words before the notes pass starts. The session page can
      // show them while the summary is still being written.
      await query(
        `update ai_jobs set result = $2::jsonb, updated_at = now() where id = $1`,
        [
          job.id,
          JSON.stringify({
            title: payload.title,
            lines,
            notes: null,
            language,
            routing,
            stage: "transcript",
            timings: { ...timings, totalMs: Date.now() - startedAt },
          }),
        ],
      );

      // Meeting transcripts get a speaker pass on the external diarizer. It
      // only needs the audio key and the words, which stay in storage so job
      // polls never carry them. A failure here never fails the notes.
      if (payload.kind === "meeting" && transcription.words?.length && storageConfigured()) {
        try {
          const wordsKey = artifactKeyFor(job.user_id, job.capture_id, "words");
          const turnsKey = artifactKeyFor(job.user_id, job.capture_id, "turns");
          await putArtifact(wordsKey, {
            words: transcription.words.map((word) => ({
              text: word.text,
              start: word.start,
              end: word.end,
              speaker: word.speaker,
            })),
          });
          await queueRefineJob({
            userId: job.user_id,
            captureId: job.capture_id,
            payload: {
              audioKey: payload.audioKey,
              contentType: payload.contentType,
              durationSec: payload.durationSec ?? 0,
              wordsKey,
              turnsKey,
              sourceJobId: job.id,
            },
          });
        } catch (error) {
          console.warn(
            "[jotbox-jobs] refine queue skipped",
            job.id,
            error instanceof Error ? error.message : error,
          );
        }
      }

      // A two hour file can spend most of the invocation on speech. Queue the
      // job again so the next invocation writes the notes with a full time
      // budget, reusing the words that just landed instead of transcribing
      // twice. Start that invocation now: waiting for a client poll would leave
      // the job stuck whenever the app is closed.
      if (Date.now() - startedAt > NOTES_HANDOFF_MS) {
        await query("update ai_jobs set status = 'queued', updated_at = now() where id = $1", [job.id]);
        void selfDispatch(origin, job.id, { hop: hop + 1, worker: true });
        return jobView(await current(job.id));
      }
    }

    const notesStarted = Date.now();
    const notes = await enhanceSession({
      kind: payload.kind,
      title: payload.title,
      scratch: payload.scratch,
      transcript: transcriptForNotes(lines).slice(0, 80_000),
      tone: payload.tone || "warm-direct",
      participants: Array.isArray(payload.participants) ? payload.participants : [],
    });
    timings.notesMs = Date.now() - notesStarted;
    const result = {
      title: payload.titleIsDefault && notes?.title ? notes.title : payload.title,
      lines,
      notes,
      language,
      routing,
      stage: "notes",
      timings: { ...timings, totalMs: Date.now() - startedAt },
    };
    const saved = await query(
      `update ai_jobs
          set status = 'done', result = $2::jsonb, error = null, finished_at = now(), updated_at = now()
        where id = $1
        returning *`,
      [job.id, JSON.stringify(result)],
    );
    return jobView(saved.rows[0]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The notes could not be written.";
    const saved = await query(
      `update ai_jobs
          set status = 'failed', error = $2, finished_at = now(), updated_at = now()
        where id = $1
        returning *`,
      [job.id, message.slice(0, 1_000)],
    );
    return jobView(saved.rows[0]);
  }
}

/**
 * Called by the external diarizer with a signed dispatch token once it has
 * uploaded the turns. Writes the refined speakers into the saved capture only
 * when the transcript still matches the job that produced it, so edits and
 * names applied in the app are never overwritten.
 */
export async function applyRefineJob(jobId) {
  const claimed = await query(
    `update ai_jobs
        set status = 'running', started_at = coalesce(started_at, now()), updated_at = now()
      where id = $1 and kind = 'refine' and status in ('queued', 'running')
      returning *`,
    [jobId],
  );
  const job = claimed.rows[0] ?? (await current(jobId));
  if (!job || job.kind !== "refine") throw new HttpError(404, "That speaker pass was not found.");
  if (job.status === "done" || job.status === "failed") return jobView(job);

  try {
    const payload = job.payload || {};
    if (!payload.wordsKey || !payload.turnsKey || !payload.sourceJobId) {
      throw new Error("The speaker pass is missing its inputs.");
    }
    const [source, wordsArtifact, turnsArtifact, capture] = await Promise.all([
      current(payload.sourceJobId),
      getArtifact(payload.wordsKey),
      getArtifact(payload.turnsKey),
      query("select transcript from captures where id = $1 and user_id = $2", [
        job.capture_id,
        job.user_id,
      ]),
    ]);
    const original = source?.result?.lines;
    if (!Array.isArray(original) || !original.length) throw new Error("The original transcript is gone.");
    if (!capture.rowCount) throw new Error("The session was deleted.");
    const saved = Array.isArray(capture.rows[0].transcript) ? capture.rows[0].transcript : [];

    if (!transcriptUnchanged(saved, original)) {
      if (!saved.length) {
        // A short meeting can finish diarization before the app saves its
        // transcript. Requeue instead of discarding the refined speakers; the
        // worker reuses the uploaded turns and skips a second diarization.
        const requeued = await query(
          `update ai_jobs
              set status = 'queued', error = 'Waiting for the session to save its transcript.',
                  updated_at = now() + interval '2 minutes'
            where id = $1
            returning *`,
          [job.id],
        );
        return jobView(requeued.rows[0] ?? job);
      }
      return finishRefine(job.id, "done", {
        result: {
          stage: "speakers",
          refined: false,
          skipped: "transcript-edited",
        },
      });
    }

    const refined = refineLines({
      lines: original,
      words: Array.isArray(wordsArtifact?.words) ? wordsArtifact.words : [],
      turns: Array.isArray(turnsArtifact?.turns) ? turnsArtifact.turns : [],
    });
    if (refined.skipped) {
      return finishRefine(job.id, "done", {
        result: { stage: "speakers", refined: false, skipped: refined.skipped },
      });
    }

    await query("update captures set transcript = $2::jsonb, updated_at = now() where id = $1", [
      job.capture_id,
      JSON.stringify(refined.lines),
    ]);
    return finishRefine(job.id, "done", {
      result: {
        stage: "speakers",
        refined: true,
        changedLines: refined.changed,
        speakerCount: refined.speakerCount,
        mapping: refined.mapping,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The speaker pass failed.";
    console.warn("[jotbox-jobs] refine apply failed", jobId, message);
    return finishRefine(job.id, "failed", { error: message });
  }
}

export async function getJob({ userId, id, origin = null }) {
  const row = await current(id);
  if (!row || row.user_id !== userId) return null;
  // Polls are cheap reads. If a dispatch was lost, hand the job to a
  // background slot again instead of blocking this request on a provider call.
  const queuedTooLong = row.status === "queued" && Date.now() - new Date(row.created_at).getTime() > 3_000;
  const stale =
    row.status === "running" &&
    row.started_at &&
    Date.now() - new Date(row.started_at).getTime() > STALE_RUNNING_MINUTES * 60_000;
  if (queuedTooLong || stale) {
    await dispatch(id, { origin });
    const fresh = await current(id);
    return jobView(fresh ?? row);
  }
  return jobView(row);
}

/**
 * The newest job for a capture, whoever started it. A reloaded tab or another
 * device can find a running job without relying on a job id in local storage.
 */
export async function getJobForCapture({ userId, captureId }) {
  const result = await query(
    `select * from ai_jobs
      where user_id = $1 and capture_id = $2 and kind = 'notes'
      order by created_at desc
      limit 1`,
    [userId, captureId],
  );
  return result.rows[0] ? jobView(result.rows[0]) : null;
}

export async function sweepJobs() {
  // The external diarizer heartbeats `updated_at` while it works, so a slow
  // meeting is not mistaken for an abandoned job.
  const result = await query(
    `update ai_jobs
        set status = 'failed', error = 'The job was abandoned before it finished.', finished_at = now(), updated_at = now()
      where status = 'running' and updated_at < now() - interval '2 hours'`,
  );
  return result.rowCount ?? 0;
}

const uuid = z.string().uuid();

const jobInput = z.object({
  id: uuid,
  title: z.string().trim().min(1).max(200),
  kind: z.enum(["meeting", "seminar", "lecture", "voice"]),
  mode: z.enum(["lecture", "group"]).optional(),
  scratch: z.string().max(200_000).default(""),
  participants: z.array(z.string().max(120)).max(100).default([]),
  context: z.unknown().optional().nullable(),
  contentType: z.string().max(120),
  audioKey: z.string().max(300),
  titleIsDefault: z.boolean().default(false),
  tone: z.string().max(40).optional(),
  durationSec: z.number().int().min(0).max(86_400).default(0),
});

async function handleJobDispatch(req, res, url, jobId) {
  requireMethod(req, ["GET"]);
  if (!uuid.safeParse(jobId).success) throw new HttpError(400, "A job id is required.");
  if (!validDispatchToken(jobId, url.searchParams.get("token") || "")) {
    throw new HttpError(403, "That dispatch is not signed.");
  }
  const origin = publicOrigin(req);
  const hop = Math.max(0, Math.min(WATCHDOG_MAX_HOPS, Number(url.searchParams.get("hop")) || 0));
  if (url.searchParams.get("apply") === "1") {
    const job = await applyRefineJob(jobId);
    sendJson(res, 200, { job });
    return;
  }
  if (url.searchParams.get("worker") === "1") {
    const job = await runJob(jobId, { origin, hop });
    if (!job) throw new HttpError(404, "That job was not found.");
    sendJson(res, 200, { job });
    return;
  }
  await watchJob(res, { origin, jobId, wakeAt: Number(url.searchParams.get("wake")) || 0, hop });
}

export async function handleTranscribeJob(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const dispatchId = url.searchParams.get("job") || "";
  if (dispatchId) {
    await handleJobDispatch(req, res, url, dispatchId);
    return;
  }
  const { user } = await requireSession(req);

  if (req.method === "POST") {
    assertSameOrigin(req);
    const parsed = jobInput.safeParse(await readJson(req, 40_000));
    if (!parsed.success) throw new HttpError(400, "That job request could not be read.");
    const input = parsed.data;
    const owned = await query("select id from captures where id = $1 and user_id = $2", [input.id, user.id]);
    if (!owned.rowCount) throw new HttpError(404, "Save the session before writing its notes.");
    const expectedKey = audioKeyFor(user.id, input.id, input.contentType);
    if (input.audioKey !== expectedKey) throw new HttpError(400, "That audio does not belong to this session.");
    const plan = await planForUser(user.id);
    const glossary = plan === "enterprise" ? await glossaryForUser(user.id).catch(() => []) : [];
    const context = sanitizeSttContext({
      ...(input.context && typeof input.context === "object" ? input.context : {}),
      title: input.title,
      kind: input.kind,
      mode: input.mode,
      names: input.participants,
    });
    const job = await createJob({
      userId: user.id,
      captureId: input.id,
      origin: publicOrigin(req),
      payload: {
        title: input.title,
        kind: input.kind,
        mode: input.mode ?? null,
        scratch: input.scratch,
        participants: input.participants,
        context,
        plan,
        glossary,
        contentType: input.contentType,
        audioKey: input.audioKey,
        titleIsDefault: input.titleIsDefault,
        tone: input.tone || "warm-direct",
        durationSec: input.durationSec,
      },
    });
    sendJson(res, 202, { job });
    return;
  }

  if (req.method === "GET") {
    const captureId = url.searchParams.get("capture") || "";
    if (captureId) {
      if (!uuid.safeParse(captureId).success) throw new HttpError(400, "A capture id is required.");
      const job = await getJobForCapture({ userId: user.id, captureId });
      sendJson(res, 200, { job });
      return;
    }
    const id = url.searchParams.get("id") || "";
    if (!uuid.safeParse(id).success) throw new HttpError(400, "A job id is required.");
    const job = await getJob({ userId: user.id, id, origin: publicOrigin(req) });
    if (!job) throw new HttpError(404, "That job was not found.");
    sendJson(res, 200, { job });
    return;
  }

  requireMethod(req, ["GET", "POST"]);
}
