#!/usr/bin/env python3
"""Compare diarization RTTM files.

With a reference RTTM this scores DER the way NIST does: 0.25s collar around
reference boundaries, optimal speaker mapping, errors split into missed speech,
false alarm and confusion. Timelines are sampled at a fixed step, so numbers are
within about one step of an exact implementation.

Without a reference it scores two systems against each other and labels the
result as agreement, not accuracy. That is the honest number when no human has
labelled speaker turns.
"""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path


def load_rttm(path):
    segments = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) < 8 or parts[0] != "SPEAKER":
            continue
        start = float(parts[3])
        duration = float(parts[4])
        segments.append((start, start + duration, parts[7]))
    if not segments:
        sys.exit(f"No SPEAKER lines in {path}")
    return sorted(segments)


def label_frames(segments, frames, step):
    labels = [None] * frames
    for start, end, speaker in segments:
        first = max(0, int(start / step))
        last = min(frames, int(round(end / step)))
        for index in range(first, last):
            if labels[index] is None:
                labels[index] = speaker
    return labels


def collar_mask(segments, frames, step, collar):
    mask = [False] * frames
    span = int(round(collar / step))
    for start, end, _ in segments:
        for boundary in (int(round(start / step)), int(round(end / step))):
            for index in range(max(0, boundary - span), min(frames, boundary + span + 1)):
                mask[index] = True
    return mask


def map_speakers(reference, hypothesis, mask):
    pairs = Counter(
        (ref, hyp)
        for ref, hyp, skip in zip(reference, hypothesis, mask)
        if not skip and ref and hyp
    )
    mapping = {}
    taken = set()
    for (ref, hyp), _ in pairs.most_common():
        if ref in mapping or hyp in taken:
            continue
        mapping[ref] = hyp
        taken.add(hyp)
    return mapping


def score(reference, hypothesis, collar, step):
    duration = max(
        max(end for _, end, _ in reference),
        max(end for _, end, _ in hypothesis),
    )
    frames = int(round(duration / step)) + 1
    ref = label_frames(reference, frames, step)
    hyp = label_frames(hypothesis, frames, step)
    mask = collar_mask(reference, frames, step, collar)
    mapping = map_speakers(ref, hyp, mask)

    total = missed = false_alarm = confusion = 0
    for ref_label, hyp_label, skip in zip(ref, hyp, mask):
        if skip:
            continue
        if ref_label:
            total += 1
            if hyp_label is None:
                missed += 1
            elif mapping.get(ref_label) != hyp_label:
                confusion += 1
        elif hyp_label is not None:
            false_alarm += 1

    def ratio(value):
        return round(value / total, 4) if total else 0.0

    return {
        "der": ratio(missed + false_alarm + confusion),
        "missed": ratio(missed),
        "falseAlarm": ratio(false_alarm),
        "confusion": ratio(confusion),
        "referenceSpeechSec": round(total * step, 2),
        "speakerCount": {
            "reference": len({speaker for _, _, speaker in reference}),
            "candidate": len({speaker for _, _, speaker in hypothesis}),
        },
        "mapping": mapping,
        "turns": {"reference": len(reference), "candidate": len(hypothesis)},
    }


def boundaries(segments):
    return sorted(start for start, _, _ in segments)


def boundary_agreement(reference, hypothesis, tolerance):
    ref_points = boundaries(reference)
    hyp_points = boundaries(hypothesis)
    matched = 0
    cursor = 0
    for point in ref_points:
        while cursor < len(hyp_points) and hyp_points[cursor] < point - tolerance:
            cursor += 1
        if cursor < len(hyp_points) and abs(hyp_points[cursor] - point) <= tolerance:
            matched += 1
            cursor += 1
    recall = matched / len(ref_points) if ref_points else 0.0

    matched_back = 0
    cursor = 0
    for point in hyp_points:
        while cursor < len(ref_points) and ref_points[cursor] < point - tolerance:
            cursor += 1
        if cursor < len(ref_points) and abs(ref_points[cursor] - point) <= tolerance:
            matched_back += 1
            cursor += 1
    precision = matched_back / len(hyp_points) if hyp_points else 0.0
    return {
        "toleranceSec": tolerance,
        "referenceBoundaries": len(ref_points),
        "candidateBoundaries": len(hyp_points),
        "recall": round(recall, 3),
        "precision": round(precision, 3),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference", required=True, help="RTTM treated as truth")
    parser.add_argument("--candidate", action="append", required=True, help="RTTM to score, repeatable")
    parser.add_argument("--label", action="append", default=[], help="Name for each candidate, in order")
    parser.add_argument("--collar", type=float, default=0.25)
    parser.add_argument("--step", type=float, default=0.01)
    parser.add_argument("--boundary-tolerance", type=float, default=0.5)
    parser.add_argument("--truth", action="store_true", help="Set when the reference is human-labelled")
    parser.add_argument("--json", default="", help="Write the full report here")
    args = parser.parse_args()

    reference = load_rttm(args.reference)
    labels = list(args.label)
    report = {"reference": args.reference, "truth": args.truth, "collar": args.collar, "systems": []}

    for index, path in enumerate(args.candidate):
        name = labels[index] if index < len(labels) else Path(path).stem
        hypothesis = load_rttm(path)
        result = {
            "name": name,
            "path": path,
            **score(reference, hypothesis, args.collar, args.step),
            "boundaries": boundary_agreement(reference, hypothesis, args.boundary_tolerance),
        }
        report["systems"].append(result)

    header = "system".ljust(22) + "spk  DER    missed  FA     conf   boundary P/R"
    print(header)
    print("-" * len(header))
    for result in report["systems"]:
        print(
            result["name"].ljust(22)
            + f"{result['speakerCount']['candidate']}/{result['speakerCount']['reference']}  "
            + f"{result['der']:.3f}  {result['missed']:.3f}   {result['falseAlarm']:.3f}  "
            + f"{result['confusion']:.3f}  {result['boundaries']['precision']:.2f}/{result['boundaries']['recall']:.2f}"
        )
    if not args.truth:
        print("\nReference is not human-labelled, so these are agreement numbers, not accuracy.")

    if args.json:
        Path(args.json).write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"\nWrote {args.json}")


if __name__ == "__main__":
    main()
