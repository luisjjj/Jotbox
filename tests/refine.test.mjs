import assert from "node:assert/strict";
import test from "node:test";
import {
  alignVoices,
  hasCustomSpeakerNames,
  refineLines,
  speakerAt,
  transcriptUnchanged,
} from "../server/api/refine.mjs";

const words = [
  { text: "so", start: 0.0, end: 0.4, speaker: 0 },
  { text: "we", start: 0.4, end: 0.8, speaker: 0 },
  { text: "met", start: 0.8, end: 1.2, speaker: 0 },
  { text: "yes", start: 1.6, end: 1.8, speaker: 5 },
  { text: "on", start: 1.8, end: 2.2, speaker: 1 },
  { text: "monday", start: 2.2, end: 2.6, speaker: 1 },
  { text: "morning", start: 2.6, end: 3.0, speaker: 1 },
];

const turns = [
  { start: 0.0, end: 1.4, speaker: "SPEAKER_00" },
  { start: 1.4, end: 3.2, speaker: "SPEAKER_01" },
];

test("speakerAt returns the overlapping voice and falls back to the nearest", () => {
  assert.equal(speakerAt(turns, 0.5), "SPEAKER_00");
  assert.equal(speakerAt(turns, 2.9), "SPEAKER_01");
  assert.equal(speakerAt(turns, 3.4), "SPEAKER_01");
  assert.equal(speakerAt([], 1), null);
});

test("a pyannote voice inherits the Scribe label it shares most words with", () => {
  const { mapping } = alignVoices(words, turns);
  assert.equal(mapping.get("SPEAKER_00"), 0);
  assert.equal(mapping.get("SPEAKER_01"), 1);
});

test("refinement folds Scribe fragments into the dominant voice", () => {
  const lines = [
    { id: "a", text: "so we met", at: 0, speaker: "Speaker 1" },
    { id: "b", text: "yes on monday morning", at: 1.6, speaker: "Speaker 6" },
  ];
  const refined = refineLines({ lines, words, turns });
  assert.equal(refined.changed, 1);
  assert.deepEqual(
    refined.lines.map((line) => [line.id, line.text, line.speaker]),
    [
      ["a", "so we met", "Speaker 1"],
      ["b", "yes on monday morning", "Speaker 2"],
    ],
  );
  assert.equal(refined.speakerCount, 2);
});

test("refinement leaves a transcript with person names alone", () => {
  const lines = [{ id: "a", text: "so we met", at: 0, speaker: "Pamela" }];
  assert.equal(hasCustomSpeakerNames(lines), true);
  assert.deepEqual(refineLines({ lines, words, turns }), { skipped: "speakers-named" });
});

test("refinement needs lines, words and turns", () => {
  assert.deepEqual(refineLines({ lines: [], words, turns }), { skipped: "missing-data" });
  assert.deepEqual(refineLines({ lines: [{ id: "a", text: "x", at: 0 }], words: [], turns }), {
    skipped: "missing-data",
  });
  assert.deepEqual(refineLines({ lines: [{ id: "a", text: "x", at: 0 }], words, turns: [] }), {
    skipped: "missing-data",
  });
});

test("the write-back guard ignores speaker changes but catches edits", () => {
  const original = [
    { id: "a", text: "so we met", at: 0, speaker: "Speaker 1" },
    { id: "b", text: "yes", at: 1.6, speaker: "Speaker 6" },
  ];
  assert.equal(
    transcriptUnchanged(
      [
        { id: "a", text: "so we met", at: 0, speaker: "Speaker 1" },
        { id: "b", text: "yes", at: 1.6, speaker: "Speaker 2" },
      ],
      original,
    ),
    true,
  );
  assert.equal(
    transcriptUnchanged(
      [
        { id: "a", text: "so we met", at: 0, speaker: "Speaker 1" },
        { id: "b", text: "yes indeed", at: 1.6, speaker: "Speaker 6" },
      ],
      original,
    ),
    false,
  );
  assert.equal(transcriptUnchanged([], original), false);
});
