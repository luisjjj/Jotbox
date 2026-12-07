#!/usr/bin/env node
// Cache one Scribe run with word timestamps and speaker ids so diarization
// systems can be compared against it. This spends provider credits, so it
// refuses to run without --yes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const inline = argv.find((item) => item.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = argv.indexOf(`--${name}`);
  if (index >= 0 && argv[index + 1] && !argv[index + 1].startsWith("--")) return argv[index + 1];
  return fallback;
};
const has = (name) => argv.includes(`--${name}`);

const MAX_SECONDS = 180;

process.env.JOTBOX_STT_PROVIDER = process.env.JOTBOX_STT_PROVIDER || "elevenlabs";

const { transcribeAudio } = await import("../../server/api/ai.mjs");

const manifestPath = resolve(process.cwd(), arg("manifest", join(here, "..", "golden", "manifest.json")));
const manifestDir = dirname(manifestPath);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const id = arg("id", "");
const language = arg("language", "en");
const outDir = resolve(process.cwd(), arg("out", join(here, "out")));

const clip = (manifest.clips || []).find((item) => item.id === id);
if (!clip) {
  console.error(`No clip "${id}" in ${manifestPath}.`);
  console.error(manifest.clips.map((item) => `  ${item.id} (${item.seconds}s)`).join("\n"));
  process.exit(1);
}
if (Number(clip.seconds) > MAX_SECONDS && !has("allow-long")) {
  console.error(`Refusing ${clip.seconds}s of paid audio. The cap is ${MAX_SECONDS}s; pass --allow-long to overrule.`);
  process.exit(1);
}
if (!process.env.ELEVENLABS_API_KEY) {
  console.error("ELEVENLABS_API_KEY is not set. Run with node --env-file-if-exists=.env.");
  process.exit(1);
}
if (!has("yes")) {
  console.error(
    `This sends up to ${clip.seconds}s of audio to Scribe and spends credits. ` +
      `Rerun with --yes once approved.`,
  );
  process.exit(1);
}

const audioPath = resolve(manifestDir, clip.audio);
if (!existsSync(audioPath)) {
  console.error(`Missing audio: ${audioPath}`);
  process.exit(1);
}

const contentTypes = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
};

const buffer = readFileSync(audioPath);
const started = Date.now();
const result = await transcribeAudio({
  buffer,
  contentType: contentTypes[extname(audioPath).toLowerCase()] || "audio/wav",
  filename: audioPath.split(/[\\/]/).pop(),
  context: { kind: "meeting", language, names: clip.names || [] },
  plan: "pro",
});
const elapsed = (Date.now() - started) / 1000;

const words = (result.words || []).map((word) => ({
  text: word.text,
  start: Number(word.start) || 0,
  end: Number(word.end) || 0,
  speaker: word.speaker ?? null,
}));

function mergeTurns(list, gap = 0.4) {
  const turns = [];
  for (const word of list) {
    if (word.speaker === null) continue;
    const last = turns[turns.length - 1];
    if (last && last.speaker === word.speaker && word.start - last.end <= gap) {
      last.end = Math.max(last.end, word.end);
      last.words += 1;
    } else {
      turns.push({ start: word.start, end: word.end, speaker: word.speaker, words: 1 });
    }
  }
  return turns;
}

const turns = mergeTurns(words);
const speakers = [...new Set(words.map((word) => word.speaker).filter((value) => value !== null))].sort();

mkdirSync(outDir, { recursive: true });
const payload = {
  clip: clip.id,
  provider: result.routing?.provider || result.provider || "unknown",
  model: result.routing?.model || "",
  language,
  wallSeconds: Number(elapsed.toFixed(1)),
  speakerCount: speakers.length,
  speakers,
  speechSec: Number(turns.reduce((total, turn) => total + (turn.end - turn.start), 0).toFixed(3)),
  turns,
  words,
};
writeFileSync(join(outDir, `${clip.id}.scribe.json`), `${JSON.stringify(payload, null, 2)}\n`, "utf8");

const rttm = turns
  .map(
    (turn) =>
      `SPEAKER ${clip.id} 1 ${turn.start.toFixed(3)} ${(turn.end - turn.start).toFixed(3)} <NA> <NA> ${turn.speaker} <NA> <NA>`,
  )
  .join("\n");
writeFileSync(join(outDir, `${clip.id}.scribe.rttm`), `${rttm}\n`, "utf8");

console.log(
  `${clip.id}: ${speakers.length} speakers, ${turns.length} turns, ${payload.speechSec}s speech, ${elapsed.toFixed(1)}s wall`,
);
