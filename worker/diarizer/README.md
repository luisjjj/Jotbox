# Diarizer worker

Optional post pass for meeting recordings. After Scribe finishes a meeting,
the app stores the word timings in R2 and queues a `refine` job. This container
polls that queue, runs pyannote on the recording, uploads the turns, and calls
the signed apply endpoint so the saved transcript gets better speaker labels.

It lives outside Vercel because pyannote needs Python plus torch and a
long-running CPU budget.

## What one pass does

1. Claims one `ai_jobs` row with `kind = 'refine'`, using `for update skip locked`
   so extra machines never duplicate work.
2. Downloads the recording from R2 and transcodes it to 16 kHz mono wav.
3. Runs `pyannote/speaker-diarization-3.1` on CPU. The harness in
   `eval/diarization` uses the same `diarize.py`.
4. Uploads `{turns, speakerCount, seconds}` to the `turnsKey` in the job.
5. Calls `GET /api/transcribe?action=job&job=<id>&token=<hmac>&apply=1`.

The app then keeps Scribe's numbering: each pyannote voice inherits the Scribe
label it shares the most words with. Transcript lines whose text or start time
changed in the app, or that carry custom person names, are left alone.

A slow meeting is protected by a heartbeat on `updated_at`. A dropped job is
reclaimed after `WORKER_CLAIM_MINUTES`, with at most `WORKER_MAX_ATTEMPTS`
tries. Deterministic failures (a missing recording, a bad apply signature) fail
immediately.

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | Same Neon database as the app. |
| `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | yes | Same bucket as the app. |
| `R2_ACCOUNT_ID` or `R2_ENDPOINT` | yes | R2 account id builds the endpoint. |
| `HF_TOKEN` | yes | Read token for the gated pyannote models. |
| `APP_ORIGIN` | yes | e.g. `https://www.jotbox.online`. |
| `JOB_DISPATCH_SECRET` | yes | Must match the app. Falls back to `CRON_SECRET` on the app side, so using the Vercel `CRON_SECRET` value as this secret also works. |
| `WORKER_POLL_SECONDS` | no | Default `10`. |
| `WORKER_MAX_ATTEMPTS` | no | Default `3`. |
| `WORKER_CLAIM_MINUTES` | no | Stale reclaim window, default `20`. |
| `WORKER_RETRY_MINUTES` | no | Delay before a retry, default `2`. |
| `WORKER_THREADS` | no | torch CPU threads, defaults to cores minus one. |
| `HF_HOME` | no | Set to `/models` in the image; mount a volume there. |

## Deploy on Fly

Build context is the repo root, because the image copies
`eval/diarization/diarize.py` as well as the worker files.

```bash
fly apps create jotbox-diarizer
fly volumes create diarizer_models --region fra --size 1 -a jotbox-diarizer

fly secrets set -a jotbox-diarizer \
  DATABASE_URL='postgresql://...' \
  APP_ORIGIN='https://www.jotbox.online' \
  JOB_DISPATCH_SECRET='...' \
  HF_TOKEN='hf_...' \
  R2_BUCKET='...' \
  R2_ACCOUNT_ID='...' \
  R2_ACCESS_KEY_ID='...' \
  R2_SECRET_ACCESS_KEY='...'

fly deploy . --config worker/diarizer/fly.toml
fly logs -a jotbox-diarizer
```

The first start downloads the pyannote checkpoints into `/models` (about 100 MB).
Later starts reuse the volume.

`fly.toml` sizes the machine at `shared-cpu-2x` / 2 GB and runs one process.
Diarization was measured at 1.8 to 2.4 times real time on a desktop CPU, so a
one-hour meeting can take over two hours here. Add machines with
`fly scale count 2` if the queue backs up; the claim query keeps them from
colliding. Size the machine up first if long meetings dominate.

Change `primary_region` to sit near the database and the recordings.

## Verifying a pass

Finish a meeting in the app, then:

```bash
fly logs -a jotbox-diarizer
```

Expect `claimed job ...`, then `job ...: N speakers`, then
`job ... applied: refined=true`. In the database:

```sql
select status, attempt, result, error from ai_jobs where kind = 'refine' order by created_at desc limit 5;
```

`result.refined = false` with `skipped = 'transcript-edited'` means someone
changed the transcript before the pass landed, which is correct behavior.
`skipped = 'speakers-named'` means the transcript already has real names.

## Run locally

```bash
cd eval/diarization && python -m venv ../.venv-diar
../.venv-diar/Scripts/pip install -r ../../worker/diarizer/requirements.txt
# set the environment, then from worker/diarizer:
python main.py
```

ffmpeg must be on `PATH`. On Windows install it with `winget install ffmpeg`.

## Tests

The mapping rules are pure JavaScript and live in `server/api/refine.mjs`:

```bash
node --test tests/refine.test.mjs
```
