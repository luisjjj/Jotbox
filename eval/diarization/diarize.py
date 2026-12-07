"""Load pyannote once and turn an audio file into speaker turns.

Shared by the eval harness (run_pyannote.py) and the production worker, so the
benchmark measures the same code that refines meetings.
"""

import os
import time
from pathlib import Path

MODEL = "pyannote/speaker-diarization-3.1"


def default_token() -> str:
    return os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_TOKEN") or ""


def load_pipeline(token: str = "", threads: int = 0):
    """Load the gated pipeline on CPU and return it ready to run."""
    token = token or default_token()
    if not token:
        raise RuntimeError(
            "Set HF_TOKEN or pass a token. The pyannote models are gated on "
            "Hugging Face; accept the terms for pyannote/speaker-diarization-3.1 first."
        )

    import torch

    # Torch 2.6+ defaults torch.load to weights_only=True; pyannote 3.4
    # checkpoints still need the old default. Lightning passes None through.
    _load = torch.load

    def _patched(*load_args, **load_kwargs):
        if load_kwargs.get("weights_only") is None:
            load_kwargs["weights_only"] = False
        return _load(*load_args, **load_kwargs)

    torch.load = _patched

    from pyannote.audio import Pipeline

    if threads:
        torch.set_num_threads(threads)

    pipeline = Pipeline.from_pretrained(MODEL, use_auth_token=token)
    if pipeline is None:
        raise RuntimeError(
            "Could not load the pipeline. Accept the terms for "
            "pyannote/speaker-diarization-3.1 and pyannote/segmentation-3.0, "
            "and check the token has read access."
        )
    pipeline.to(torch.device("cpu"))
    return pipeline


def diarize_file(
    pipeline,
    audio: Path,
    *,
    num_speakers: int = 0,
    min_speakers: int = 0,
    max_speakers: int = 0,
) -> dict:
    """Run diarization and return timed turns sorted by start time."""
    params = {}
    if num_speakers:
        params["num_speakers"] = int(num_speakers)
    else:
        if min_speakers:
            params["min_speakers"] = int(min_speakers)
        if max_speakers:
            params["max_speakers"] = int(max_speakers)

    started = time.time()
    result = pipeline(str(audio), **params)
    elapsed = time.time() - started
    # pyannote 3.3+ wraps the annotation in DiarizeOutput.
    annotation = getattr(result, "speaker_diarization", result)

    turns = [
        {"start": round(turn.start, 3), "end": round(turn.end, 3), "speaker": speaker}
        for turn, _, speaker in annotation.itertracks(yield_label=True)
    ]
    turns.sort(key=lambda turn: (turn["start"], turn["end"]))

    speakers = sorted({turn["speaker"] for turn in turns})
    return {
        "model": MODEL,
        "seconds": round(elapsed, 2),
        "params": params,
        "speakers": speakers,
        "speakerCount": len(speakers),
        "speechSec": round(sum(turn["end"] - turn["start"] for turn in turns), 3),
        "turns": turns,
    }
