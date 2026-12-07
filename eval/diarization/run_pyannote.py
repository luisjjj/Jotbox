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
from pathlib import Path

from diarize import diarize_file, load_pipeline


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

    try:
        pipeline = load_pipeline(args.token, args.threads)
    except Exception as error:
        sys.exit(f"Could not load the diarizer: {error}")

    out = Path(args.out) if args.out else audio.with_suffix("")
    out.parent.mkdir(parents=True, exist_ok=True)
    rttm_path = Path(f"{out}.rttm")
    json_path = Path(f"{out}.json")

    result = diarize_file(
        pipeline,
        audio,
        num_speakers=args.num_speakers or 0,
        min_speakers=args.min_speakers or 0,
        max_speakers=args.max_speakers or 0,
    )
    turns = result["turns"]
    stem = audio.stem
    with rttm_path.open("w", encoding="utf-8") as handle:
        for turn in turns:
            duration = turn["end"] - turn["start"]
            handle.write(
                f"SPEAKER {stem} 1 {turn['start']:.3f} {duration:.3f} "
                f"<NA> <NA> {turn['speaker']} <NA> <NA>\n"
            )

    payload = {"clip": stem, **result}
    json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print(
        f"{stem}: {result['speakerCount']} speakers, {len(turns)} turns, "
        f"{result['speechSec']}s speech in {result['seconds']:.1f}s -> {json_path}"
    )


if __name__ == "__main__":
    main()
