#!/usr/bin/env python3
"""Apply pyannote turns to Scribe words.

This is the candidate pipeline: keep Scribe's words and timings, replace its
speaker ids with the pyannote turn that covers each word. Reports how many words
changed speaker, which is the number that matters if this ships.
"""

import argparse
import json
from pathlib import Path


def load_rttm(path):
    segments = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) < 8 or parts[0] != "SPEAKER":
            continue
        start = float(parts[3])
        segments.append((start, start + float(parts[4]), parts[7]))
    return sorted(segments)


def speaker_at(segments, moment):
    for start, end, speaker in segments:
        if start <= moment <= end:
            return speaker
    # A word just outside a boundary still belongs to the nearest turn.
    nearest = min(segments, key=lambda item: min(abs(item[0] - moment), abs(item[1] - moment)))
    return nearest[2]


def speaker_mapping(words):
    """Map Scribe speaker ids onto pyannote ids by shared words, greedily."""
    pairs = {}
    for word in words:
        before = word.get("scribeSpeaker")
        after = word["speaker"]
        if before is None:
            continue
        pairs[(before, after)] = pairs.get((before, after), 0) + 1
    mapping = {}
    taken = set()
    for (before, after), _ in sorted(pairs.items(), key=lambda item: -item[1]):
        if before in mapping or after in taken:
            continue
        mapping[before] = after
        taken.add(after)
    return mapping


def merge_turns(words, gap=0.4):
    turns = []
    for word in words:
        if word["speaker"] is None:
            continue
        last = turns[-1] if turns else None
        if last and last["speaker"] == word["speaker"] and word["start"] - last["end"] <= gap:
            last["end"] = max(last["end"], word["end"])
        else:
            turns.append({"start": word["start"], "end": word["end"], "speaker": word["speaker"]})
    return turns


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("scribe_json")
    parser.add_argument("rttm")
    parser.add_argument("--out", default="", help="Output stem, defaults beside the scribe json")
    args = parser.parse_args()

    source = json.loads(Path(args.scribe_json).read_text(encoding="utf-8"))
    turns = load_rttm(args.rttm)
    out = Path(args.out) if args.out else Path(args.scribe_json).with_suffix("")

    words = source.get("words", [])
    for word in words:
        word["scribeSpeaker"] = word.get("speaker")
        middle = (float(word["start"]) + float(word["end"])) / 2
        word["speaker"] = speaker_at(turns, middle)

    mapping = speaker_mapping(words)
    changed = sum(1 for word in words if mapping.get(word["scribeSpeaker"]) != word["speaker"])
    for word in words:
        word.pop("scribeSpeaker", None)

    hybrid_turns = merge_turns(words)
    speakers = sorted({word["speaker"] for word in words if word.get("speaker")})
    payload = {
        **{key: source.get(key) for key in ("clip", "provider", "model", "language")},
        "source": str(args.scribe_json),
        "turnsFrom": str(args.rttm),
        "speakerCount": len(speakers),
        "speakers": speakers,
        "words": words,
        "turns": hybrid_turns,
        "changed": {
            "words": changed,
            "share": round(changed / len(words), 4) if words else 0.0,
            "scribeSpeakerCount": source.get("speakerCount"),
        },
    }
    out.with_suffix(".hybrid.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")

    rttm = "\n".join(
        f"SPEAKER {source.get('clip', 'clip')} 1 {turn['start']:.3f} "
        f"{turn['end'] - turn['start']:.3f} <NA> <NA> {turn['speaker']} <NA> <NA>"
        for turn in hybrid_turns
    )
    out.with_suffix(".hybrid.rttm").write_text(f"{rttm}\n", encoding="utf-8")

    print(
        f"{source.get('clip', 'clip')}: {len(speakers)} speakers (Scribe had "
        f"{source.get('speakerCount')}), {changed}/{len(words)} words relabelled, "
        f"{len(hybrid_turns)} turns -> {out.with_suffix('.hybrid.json')}"
    )


if __name__ == "__main__":
    main()
