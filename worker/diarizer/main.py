#!/usr/bin/env python3
"""External pyannote worker for JotBox meeting speaker refinement.

Polls `ai_jobs` for queued `refine` rows, pulls the recording from R2, runs
pyannote on CPU, uploads the turns, then calls the signed apply endpoint so the
Vercel side writes the refined speakers into the saved transcript.

The worker holds no state beyond the model cache. A job it drops is reclaimed
by the same machine after restart or by another machine once it goes stale.
"""

import hashlib
import hmac
import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import boto3
import psycopg
from botocore.config import Config
from botocore.exceptions import ClientError
from psycopg.rows import dict_row

from diarize import MODEL, diarize_file, load_pipeline

log = logging.getLogger("jotbox-diarizer")

POLL_SECONDS = float(os.environ.get("WORKER_POLL_SECONDS", "10"))
CLAIM_MINUTES = int(os.environ.get("WORKER_CLAIM_MINUTES", "20"))
RETRY_MINUTES = int(os.environ.get("WORKER_RETRY_MINUTES", "2"))
MAX_ATTEMPTS = int(os.environ.get("WORKER_MAX_ATTEMPTS", "3"))
HEARTBEAT_SECONDS = int(os.environ.get("WORKER_HEARTBEAT_SECONDS", "60"))
APPLY_TIMEOUT_SECONDS = int(os.environ.get("WORKER_APPLY_TIMEOUT_SECONDS", "120"))


def env(*names: str, default: str = "") -> str:
    for name in names:
        value = (os.environ.get(name) or "").strip()
        if value:
            return value
    return default


def require(*names: str) -> str:
    value = env(*names)
    if not value:
        sys.exit(f"Missing environment variable: {' or '.join(names)}")
    return value


class PermanentError(Exception):
    """A failure a retry cannot fix, such as missing job inputs."""


class ApplyError(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"apply answered {status}: {body[:200]}")
        self.status = status


def r2_config() -> dict:
    bucket = require("R2_BUCKET", "S3_BUCKET")
    access = require("R2_ACCESS_KEY_ID", "S3_ACCESS_KEY_ID")
    secret = require("R2_SECRET_ACCESS_KEY", "S3_SECRET_ACCESS_KEY")
    account = env("R2_ACCOUNT_ID")
    endpoint = env("R2_ENDPOINT", "S3_ENDPOINT")
    if not endpoint and account:
        endpoint = f"https://{account}.r2.cloudflarestorage.com"
    if not endpoint:
        sys.exit("Missing environment variable: R2_ENDPOINT or R2_ACCOUNT_ID")
    return {"bucket": bucket, "access": access, "secret": secret, "endpoint": endpoint}


def s3_client(config: dict):
    return boto3.client(
        "s3",
        endpoint_url=config["endpoint"],
        aws_access_key_id=config["access"],
        aws_secret_access_key=config["secret"],
        region_name=env("R2_REGION", "S3_REGION", default="auto"),
        config=Config(signature_version="s3v4"),
    )


def connect_db(url: str):
    return psycopg.connect(url, autocommit=True, row_factory=dict_row)


CLAIM_SQL = """
with picked as (
  select id
    from ai_jobs
   where kind = 'refine'
     and attempt < %(max_attempts)s
     and (
       (status = 'queued' and updated_at <= now())
       or (status = 'running' and updated_at < now() - (%(claim_minutes)s * interval '1 minute'))
     )
   order by created_at
   for update skip locked
   limit 1
)
update ai_jobs
   set status = 'running',
       attempt = attempt + 1,
       started_at = coalesce(started_at, now()),
       updated_at = now()
  from picked
 where ai_jobs.id = picked.id
returning ai_jobs.*
"""


def fail_exhausted(db) -> None:
    db.execute(
        """
        update ai_jobs
           set status = 'failed',
               error = 'The speaker pass was abandoned after repeated attempts.',
               finished_at = now(),
               updated_at = now()
         where kind = 'refine'
           and status in ('queued', 'running')
           and attempt >= %s
           and updated_at < now() - interval '5 minutes'
        """,
        (MAX_ATTEMPTS,),
    )


class Heartbeat(threading.Thread):
    """Keeps `updated_at` fresh so a long meeting is not reclaimed as stale."""

    def __init__(self, db_url: str, job_id):
        super().__init__(daemon=True)
        self.db_url = db_url
        self.job_id = job_id
        self.stop_event = threading.Event()

    def run(self) -> None:
        while not self.stop_event.wait(HEARTBEAT_SECONDS):
            try:
                with connect_db(self.db_url) as conn:
                    conn.execute(
                        "update ai_jobs set updated_at = now() where id = %s and status = 'running'",
                        (self.job_id,),
                    )
            except Exception as error:  # noqa: BLE001 - keep beating
                log.warning("heartbeat failed for %s: %s", self.job_id, error)

    def stop(self) -> None:
        self.stop_event.set()
        self.join(timeout=5)


def transcode(source: Path, target: Path) -> None:
    """16 kHz mono wav. Scribe uploads are usually Opus, which pyannote cannot read."""
    subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(source),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            str(target),
        ],
        check=True,
        timeout=900,
    )


def download_audio(client, config: dict, object_key: str, target: Path) -> None:
    try:
        client.download_file(config["bucket"], object_key, str(target))
    except ClientError as error:
        code = error.response.get("Error", {}).get("Code", "")
        if code in ("404", "NoSuchKey"):
            raise PermanentError(f"The recording {object_key} is gone.") from error
        raise


def upload_turns(client, config: dict, object_key: str, payload: dict) -> None:
    client.put_object(
        Bucket=config["bucket"],
        Key=object_key,
        Body=json.dumps(payload).encode("utf-8"),
        ContentType="application/json",
    )


def apply_url(origin: str, job_id, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), f"jotbox-job:{job_id}".encode("utf-8"), hashlib.sha256)
    return (
        f"{origin.rstrip('/')}/api/transcribe"
        f"?action=job&job={job_id}&token={digest.hexdigest()}&apply=1"
    )


def call_apply(url: str) -> dict:
    request = urllib.request.Request(url, headers={"x-jotbox-dispatch": "1"})
    try:
        with urllib.request.urlopen(request, timeout=APPLY_TIMEOUT_SECONDS) as response:
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", "replace")
        raise ApplyError(error.code, body) from error
    return json.loads(body or "{}")


def refine_one(db, client, config: dict, job, pipeline, origin: str, secret: str) -> None:
    job_id = job["id"]
    payload = job.get("payload") or {}
    for key in ("audioKey", "turnsKey"):
        if not payload.get(key):
            raise PermanentError(f"The speaker pass is missing {key}.")

    uploaded = (job.get("result") or {}).get("stage") == "speakers-uploaded"
    if uploaded:
        # A previous attempt uploaded the turns but the transcript was not saved
        # yet. Applying again is cheap and skips a full diarization.
        log.info("job %s: turns already uploaded, calling apply", job_id)
        applied = call_apply(apply_url(origin, job_id, secret))
        log_apply(job_id, applied)
        return

    with tempfile.TemporaryDirectory(prefix="jotbox-diar-") as work:
        directory = Path(work)
        suffix = Path(payload["audioKey"]).suffix or ".bin"
        source = directory / f"source{suffix}"
        audio = directory / "audio.wav"

        download_audio(client, config, payload["audioKey"], source)
        transcode(source, audio)
        result = diarize_file(pipeline, audio)

        upload_turns(
            client,
            config,
            payload["turnsKey"],
            {
                "model": MODEL,
                "source": payload.get("sourceJobId"),
                "seconds": result["seconds"],
                "speakerCount": result["speakerCount"],
                "turns": result["turns"],
            },
        )

    db.execute(
        "update ai_jobs set result = %s::jsonb, updated_at = now() where id = %s",
        (
            json.dumps(
                {
                    "stage": "speakers-uploaded",
                    "speakerCount": result["speakerCount"],
                    "seconds": result["seconds"],
                }
            ),
            job_id,
        ),
    )
    log.info(
        "job %s: %s speakers, %ss audio in %ss",
        job_id,
        result["speakerCount"],
        result["speechSec"],
        result["seconds"],
    )

    applied = call_apply(apply_url(origin, job_id, secret))
    log_apply(job_id, applied)


def log_apply(job_id, applied: dict) -> None:
    finished = applied.get("job") or {}
    finished_result = finished.get("result") or {}
    if finished.get("status") == "done":
        log.info(
            "job %s applied: refined=%s changed=%s",
            job_id,
            finished_result.get("refined"),
            finished_result.get("changedLines"),
        )
    else:
        log.warning("job %s apply answered %s: %s", job_id, finished.get("status"), finished.get("error"))


def mark_failure(db, job, error: Exception) -> None:
    job_id = job["id"]
    attempt = int(job.get("attempt") or 0)
    message = str(error) or error.__class__.__name__
    permanent = isinstance(error, PermanentError) or (
        isinstance(error, ApplyError) and 400 <= error.status < 500
    )
    if permanent or attempt >= MAX_ATTEMPTS:
        log.error("job %s failed for good: %s", job_id, message)
        db.execute(
            """
            update ai_jobs
               set status = 'failed', error = %s, finished_at = now(), updated_at = now()
             where id = %s
            """,
            (message[:1000], job_id),
        )
        return
    log.warning("job %s attempt %s failed, retrying in %sm: %s", job_id, attempt, RETRY_MINUTES, message)
    # A future updated_at delays the next claim without another queue table.
    db.execute(
        """
        update ai_jobs
           set status = 'queued',
               error = %s,
               updated_at = now() + (%s * interval '1 minute')
         where id = %s
        """,
        (message[:1000], RETRY_MINUTES, job_id),
    )


def main() -> None:
    logging.basicConfig(
        level=env("WORKER_LOG_LEVEL", default="INFO").upper(),
        format="%(asctime)s %(levelname)s %(message)s",
    )

    db_url = require("DATABASE_URL")
    origin = require("APP_ORIGIN")
    secret = require("JOB_DISPATCH_SECRET", "CRON_SECRET")
    config = r2_config()
    token = require("HF_TOKEN")
    threads = int(env("WORKER_THREADS", default=str(max(1, (os.cpu_count() or 2) - 1))))

    log.info(
        "starting: model=%s bucket=%s origin=%s poll=%ss attempts=%s",
        MODEL,
        config["bucket"],
        origin,
        POLL_SECONDS,
        MAX_ATTEMPTS,
    )
    pipeline = load_pipeline(token, threads)
    client = s3_client(config)
    db = connect_db(db_url)

    while True:
        fail_exhausted(db)
        job = db.execute(
            CLAIM_SQL, {"max_attempts": MAX_ATTEMPTS, "claim_minutes": CLAIM_MINUTES}
        ).fetchone()
        if not job:
            time.sleep(POLL_SECONDS)
            continue

        log.info("claimed job %s (attempt %s)", job["id"], job["attempt"])

        heartbeat = Heartbeat(db_url, job["id"])
        heartbeat.start()
        try:
            refine_one(db, client, config, job, pipeline, origin, secret)
        except Exception as error:  # noqa: BLE001 - recorded on the job
            log.exception("job %s raised", job["id"])
            mark_failure(db, job, error)
        finally:
            heartbeat.stop()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
