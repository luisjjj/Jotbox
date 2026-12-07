/**
 * Pure helpers for the post-transcription speaker refinement.
 *
 * pyannote runs on an external worker and writes turns; this module decides
 * how those turns land on the transcript. Scribe's own labels stay the
 * reference so a "Speaker 3" in the notes keeps meaning the same person after
 * refinement: each pyannote voice inherits the Scribe label it shares the most
 * words with, and Scribe's small fragment labels fold into the dominant voice.
 */

const DEFAULT_SPEAKER = /^Speaker \d+$/;

export function midpoint(word) {
  return (Number(word.start) + Number(word.end)) / 2;
}

export function speakerAt(turns, moment) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const turn of turns) {
    const start = Number(turn.start);
    const end = Number(turn.end);
    if (start <= moment && moment <= end) return turn.speaker;
    const distance = Math.min(Math.abs(start - moment), Math.abs(end - moment));
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = turn;
    }
  }
  return nearest?.speaker ?? null;
}

export function hasCustomSpeakerNames(lines) {
  return (Array.isArray(lines) ? lines : []).some(
    (line) => line?.speaker && !DEFAULT_SPEAKER.test(line.speaker),
  );
}

/**
 * Gives every word the pyannote voice speaking at its midpoint, then maps each
 * voice onto the Scribe label it overlaps most. Returns the label per word and
 * a readable mapping for the job result.
 */
export function alignVoices(words, turns) {
  const voiceByWord = words.map((word) => speakerAt(turns, midpoint(word)));
  const pairs = new Map();
  words.forEach((word, index) => {
    if (word.speaker === undefined || word.speaker === null) return;
    const voice = voiceByWord[index];
    if (voice === null) return;
    const key = `${voice}\u0000${word.speaker}`;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  });

  const mapping = new Map();
  const taken = new Set();
  for (const [key, count] of [...pairs].sort((left, right) => right[1] - left[1])) {
    const [voice, scribe] = key.split("\u0000");
    if (mapping.has(voice) || taken.has(scribe)) continue;
    mapping.set(voice, Number(scribe));
    taken.add(Number(scribe));
  }

  // A voice with no shared words (a turn Scribe heard as noise) still needs a
  // label. Reuse the first unused Scribe index before inventing one past it.
  for (const voice of new Set(voiceByWord)) {
    if (voice === null || mapping.has(voice)) continue;
    let index = 0;
    while (taken.has(index)) index += 1;
    mapping.set(voice, index);
    taken.add(index);
  }

  const labelByWord = voiceByWord.map((voice) => (voice === null ? null : mapping.get(voice)));
  return { labelByWord, mapping };
}

/**
 * Re-labels existing transcript lines in place. Lines are kept whole, so ids,
 * text and starts survive; a line that spans a speaker change takes the voice
 * that covers most of its words. When the counts tie the current label wins,
 * which keeps refinement from churning lines it cannot decide.
 */
export function refineLines({ lines, words, turns }) {
  const list = Array.isArray(lines) ? lines : [];
  if (!list.length || !Array.isArray(words) || !words.length || !Array.isArray(turns) || !turns.length) {
    return { skipped: "missing-data" };
  }
  if (hasCustomSpeakerNames(list)) return { skipped: "speakers-named" };

  const { labelByWord, mapping } = alignVoices(words, turns);
  const ordered = [...list].sort((left, right) => Number(left.at) - Number(right.at));
  const refined = [];
  let wordIndex = 0;
  let changed = 0;

  for (let index = 0; index < ordered.length; index += 1) {
    const line = ordered[index];
    const start = Number(line.at);
    const end = index + 1 < ordered.length ? Number(ordered[index + 1].at) : Infinity;
    while (wordIndex < words.length && Number(words[wordIndex].start) < start) wordIndex += 1;

    const tally = new Map();
    let cursor = wordIndex;
    while (cursor < words.length && Number(words[cursor].start) < end) {
      const label = labelByWord[cursor];
      if (label !== undefined && label !== null) {
        tally.set(label, (tally.get(label) ?? 0) + 1);
      }
      cursor += 1;
    }

    let best = null;
    let bestCount = -1;
    for (const [label, count] of tally) {
      if (count > bestCount) {
        best = label;
        bestCount = count;
      }
    }
    const nextSpeaker =
      best === null ? line.speaker : `Speaker ${Number(best) + 1}`;
    if (nextSpeaker !== line.speaker) changed += 1;
    refined.push({ ...line, speaker: nextSpeaker });
  }

  return {
    lines: refined,
    changed,
    speakerCount: new Set(refined.map((line) => line.speaker)).size,
    mapping: [...mapping].map(([voice, scribe]) => ({ voice, speaker: `Speaker ${scribe + 1}` })),
  };
}

/** True when the saved transcript still matches the job that produced it. */
export function transcriptUnchanged(current, original) {
  if (!Array.isArray(current) || !Array.isArray(original) || current.length !== original.length) {
    return false;
  }
  return current.every((line, index) => {
    const source = original[index];
    return (
      line?.id === source?.id &&
      line?.text === source?.text &&
      Number(line?.at) === Number(source?.at)
    );
  });
}
