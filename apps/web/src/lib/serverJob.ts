import { ApiError, api, retrying } from "./api";
import { getFocusMode, getSessionLanguage } from "./listening";
import { useSessions } from "./store";
import type { Session, TranscriptLine } from "./types";

export type JobOutcome =
  | { state: "done"; title: string; lines: TranscriptLine[]; notes: NonNullable<Session["notes"]> }
  | { state: "failed"; message: string }
  | { state: "pending" }
  | { state: "unavailable" };

export interface JobProgress {
  title: string;
  lines: TranscriptLine[];
}

const JOB_POLL_MS = 700;
const JOB_POLL_SLOW_MS = 2500;
const JOB_POLL_SLOW_AFTER_MS = 2 * 60_000;
// Long recordings can take a while to transcribe. Past this point the session
// page takes over the polling, so the wait never dies with the capture screen.
const JOB_POLL_MAX_MS = 25 * 60_000;
// A flaky connection should not turn into a failed capture. Keep polling
// through dropped requests; the session page keeps the wait alive after this.
const POLL_ERROR_LIMIT = 12;
const UPLOAD_HINT = "The recording could not be uploaded. Check your connection and try again.";

// Vercel rejects bodies over 4.5 MB before the function runs, so a recording
// larger than this cannot be read by the inline fallback.
const INLINE_AUDIO_LIMIT = 3_500_000;

function sleep(ms: number) {
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms));
}

/**
 * Hands the audio to the server job queue. Returns "unavailable" when the
 * server cannot take it, so the caller can fall back to the inline path for
 * small recordings. "pending" means the job is still running after a long wait
 * (or the polls kept dropping); the session keeps its job id so the session
 * page can finish the wait on its own.
 */
export async function runServerJob({
  session,
  blob,
  titleIsDefault,
  onProgress,
}: {
  session: Session;
  blob: Blob;
  titleIsDefault: boolean;
  onProgress?: (progress: JobProgress) => void;
}): Promise<JobOutcome> {
  try {
    // Saving and starting are idempotent on the server, so a dropped request
    // can be repeated without spending a second transcription.
    await retrying(() => api.saveCapture(session));
    const stored = await api.uploadCaptureAudio(session.id, blob);
    let job = (
      await retrying(() =>
        api.startTranscribeJob({
        id: session.id,
        title: session.title,
        kind: session.kind,
        scratch: session.scratch,
        participants: (session.participants ?? []).map((person) => person.name),
        context: {
          title: session.title,
          kind: session.kind,
          names: (session.participants ?? []).map((person) => person.name),
          focus: getFocusMode(),
          language: getSessionLanguage(),
        },
        contentType: blob.type || "audio/webm",
        audioKey: stored.key,
        titleIsDefault,
        durationSec: Math.max(0, Math.round(session.durationSec)),
      }),
      )
    ).job;
    // Keep the job on the session. A reload, or a wait longer than this
    // screen, can then pick it up without transcribing the audio twice.
    useSessions.getState().patch(session.id, { jobId: job.id });
    const startedAt = Date.now();
    const deadline = startedAt + JOB_POLL_MAX_MS;
    let delay = 250;
    let publishedAt = 0;
    let pollErrors = 0;
    while (job.status === "queued" || job.status === "running") {
      if (Date.now() > deadline) return { state: "pending" };
      await sleep(delay);
      try {
        job = await api.getTranscribeJob(job.id);
        pollErrors = 0;
      } catch (error) {
        // A finished or removed job will not come back by waiting.
        if (error instanceof ApiError && error.status === 404) {
          return { state: "failed", message: "That recording is no longer being read. Retry to start again." };
        }
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          return { state: "failed", message: error.message };
        }
        // The words may already be on screen, and the session page can finish
        // the wait, so a run of dropped polls hands over instead of failing.
        pollErrors += 1;
        if (pollErrors >= POLL_ERROR_LIMIT) return { state: "pending" };
        delay = Math.min(5000, Math.round(delay * 1.5));
        continue;
      }
      // The server publishes the words before it starts writing notes.
      // Show them right away instead of waiting for the summary.
      if (job.result?.lines.length && job.updatedAt !== publishedAt) {
        publishedAt = job.updatedAt;
        onProgress?.({
          title: job.result.title || session.title,
          lines: job.result.lines,
        });
      }
      delay = Date.now() - startedAt > JOB_POLL_SLOW_AFTER_MS ? JOB_POLL_SLOW_MS : JOB_POLL_MS;
    }
    if (job.status === "done" && job.result?.notes) {
      return {
        state: "done",
        title: job.result.title || session.title,
        lines: job.result.lines,
        notes: job.result.notes,
      };
    }
    if (job.status === "done") {
      return { state: "failed", message: "The notes came back empty. Try again from the session page." };
    }
    if (job.status === "failed") {
      return { state: "failed", message: job.error || "The notes could not be written." };
    }
    return { state: "pending" };
  } catch (error) {
    // A plan limit is final: do not spend a provider call on the fallback.
    if (error instanceof ApiError && error.status === 402) {
      return { state: "failed", message: error.message };
    }
    // The upload could not complete. For a long recording the inline fallback
    // cannot carry the file through a serverless body limit, so say plainly
    // that the retry from the session page is needed.
    if (blob.size > INLINE_AUDIO_LIMIT) {
      const message =
        error instanceof ApiError && error.status > 0 && error.status < 500 ? error.message : UPLOAD_HINT;
      return { state: "failed", message };
    }
    return { state: "unavailable" };
  }
}
