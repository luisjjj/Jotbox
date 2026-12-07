#!/usr/bin/env python3
"""Run pyannote speaker diarization on one clip and write RTTM plus JSON.

The pyannote models are gated on Hugging Face. Accept the terms for
pyannote/speaker-diarization-3.1 and pyannote/segmentation-3.0, then export
HF_TOKEN (read scope) before running.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

MODEL = "pyannote/speaker-diarization-3.1"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("audio", help="Path to a wav/mp3/flac file")
    parser.add_argument("--out", default="", help="Output stem, defaults next to the audio")
    parser.add_argument(
        "--token",
        default=os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_TOKEN") or "",
        help="Hugging Face read token, defaults to HF_TOKEN",
    )
    parser.add_argument("--num-speakers", type=int, default=None)
    parser.add_argument("--min-speakers", type=int, default=None)
    parser.add_argument("--max-speakers", type=int, default=None)
    parser.add_argument("--threads", type=int, default=max(1, (os.cpu_count() or 4) - 1))
    args = parser.parse_args()

    audio = Path(args.audio)
    if not audio.exists():
        sys.exit(f"Missing audio: {audio}")
    if not args.token:
        sys.exit(
            "Set HF_TOKEN or pass --token. The pyannote models are gated on Hugging Face; "
            "accept the terms for pyannote/speaker-diarization-3.1 first."
        )

    out = Path(args.out) if args.out else audio.with_suffix("")
    out.parent.mkdir(parents=True, exist_ok=True)
    rttm_path = Path(f"{out}.rttm")
    json_path = Path(f"{out}.json")

    import torch

    # Torch 2.6+ defaults torch.load to weights_only=True; pyannote 3.4
    # checkpoints still need the old default. Lightning passes None through.
    _torch_load = torch.load

    def _load(*load_args, **load_kwargs):
        if load_kwargs.get("weights_only") is None:
            load_kwargs["weights_only"] = False
        return _torch_load(*load_args, **load_kwargs)

    torch.load = _load

    from pyannote.audio import Pipeline

    torch.set_num_threads(args.threads)

    try:
        pipeline = Pipeline.from_pretrained(MODEL, use_auth_token=args.token)
    except Exception as error:
        sys.exit(
            f"Could not load {MODEL}: {error}\n"
            "Accept the terms for pyannote/speaker-diarization-3.1 and "
            "pyannote/segmentation-3.0, and check the token has read access."
        )
    if pipeline is None:
        sys.exit(
            "Could not load the pipeline. Accept the terms for "
            "pyannote/speaker-diarization-3.1 and pyannote/segmentation-3.0, "
            "and check the token has read access."
        )
    pipeline.to(torch.device("cpu"))

    params = {}
    if args.num_speakers:
        params["num_speakers"] = args.num_speakers
    else:
        if args.min_speakers:
            params["min_speakers"] = args.min_speakers
        if args.max_speakers:
            params["max_speakers"] = args.max_speakers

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

    stem = audio.stem
    with rttm_path.open("w", encoding="utf-8") as handle:
        for turn in turns:
            duration = turn["end"] - turn["start"]
            handle.write(
                f"SPEAKER {stem} 1 {turn['start']:.3f} {duration:.3f} "
                f"<NA> <NA> {turn['speaker']} <NA> <NA>\n"
            )

    speakers = sorted({turn["speaker"] for turn in turns})
    payload = {
        "clip": stem,
        "model": MODEL,
        "seconds": round(elapsed, 2),
        "params": params,
        "speakers": speakers,
        "speakerCount": len(speakers),
        "speechSec": round(sum(t["end"] - t["start"] for t in turns), 3),
        "turns": turns,
    }
    json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print(
        f"{stem}: {len(speakers)} speakers, {len(turns)} turns, "
        f"{payload['speechSec']}s speech in {elapsed:.1f}s -> {json_path}"
    )


if __name__ == "__main__":
    main()
