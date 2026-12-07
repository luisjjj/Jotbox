# Diarization benchmark

Compares speaker diarization systems on the same audio, before deciding whether
pyannote replaces Scribe's built-in speaker labels or just improves the turns.

Three systems are on the table:

1. **Scribe built-in** from `timestampsGranularity: "word"` plus `diarize: true`.
2. **pyannote alone** from `pyannote/speaker-diarization-3.1`.
3. **pyannote turns on Scribe words**, the pipeline change that would ship.

## Setup

```bash
# Python 3.11 venv, CPU torch, pyannote 3.1
"C:/Users/Windows 11/AppData/Roaming/uv/python/cpython-3.11.17-windows-x86_64-none/python.exe" -m venv eval/.venv-diar
eval/.venv-diar/Scripts/python.exe -m pip install --no-cache-dir \
  "torch==2.8.0" "torchaudio==2.8.0" "pyannote.audio==3.4.0" \
  "huggingface_hub>=0.23,<0.26"
```

Pin torch and torchaudio together. pyannote.audio 3.4 imports
`torchaudio.AudioMetaData`, which torchaudio removed in 2.9, so 2.8.0 is the
newest pair that works; a newer torch already breaks the import. pyannote.audio
4.x also pulls `torchcodec`, which wants FFmpeg shared libraries on Windows; 3.4
keeps the torchaudio path and the 3.1 pipeline. Leave out
`--only-binary=:all:` here: `docopt` ships only as source and builds in seconds.

Pin `huggingface_hub` below 0.26 too. pyannote 3.4 calls
`hf_hub_download(use_auth_token=...)`, and newer hub releases removed that
argument, which fails at load time with a confusing TypeError. `run_pyannote.py`
also relaxes torch's `weights_only` default, since torch 2.6+ refuses the old
checkpoint format pyannote still ships.

The models are gated. Accept the terms for
[`pyannote/speaker-diarization-3.1`](https://huggingface.co/pyannote/speaker-diarization-3.1)
and [`pyannote/segmentation-3.0`](https://huggingface.co/pyannote/segmentation-3.0),
then put a read token in `.env` as `HF_TOKEN=hf_...` (or export it). Never commit it.

## Run

```bash
# 1. pyannote on one clip
eval/.venv-diar/Scripts/python.exe eval/diarization/run_pyannote.py \
  eval/golden/audio/brekete-mixed-1490.mp3 --out eval/diarization/out/brekete-mixed-1490.pyannote

# 2. Scribe words with speaker ids. Paid call, 90s, needs approval and --yes.
node --env-file-if-exists=.env eval/diarization/scribe_words.mjs \
  --id brekete-mixed-1490 --language en --out eval/diarization/out --yes

# 3. Apply pyannote turns to Scribe words, the pipeline change that would ship
eval/.venv-diar/Scripts/python.exe eval/diarization/align_turns.py \
  eval/diarization/out/brekete-mixed-1490.scribe.json \
  eval/diarization/out/brekete-mixed-1490.pyannote.rttm

# 4. Agreement, no human labels yet
eval/.venv-diar/Scripts/python.exe eval/diarization/compare.py \
  --reference eval/diarization/out/brekete-mixed-1490.scribe.rttm \
  --candidate eval/diarization/out/brekete-mixed-1490.pyannote.rttm --label pyannote

# 5. Real accuracy once one clip has hand-labelled turns
eval/.venv-diar/Scripts/python.exe eval/diarization/compare.py --truth \
  --reference eval/diarization/out/brekete-mixed-1490.truth.rttm \
  --candidate eval/diarization/out/brekete-mixed-1490.scribe.rttm --label scribe \
  --candidate eval/diarization/out/brekete-mixed-1490.pyannote.rttm --label pyannote
```

`compare.py` prints DER (0.25s collar), missed, false alarm, confusion, speaker
counts and boundary precision/recall. Without `--truth` it says so in the output:
two systems agreeing is not the same as either being right.

The same steps are wired as `npm run eval:diar:pyannote`, `npm run eval:diar:scribe`,
`npm run eval:diar:align` and `npm run eval:diar:compare`, with extra arguments after `--`.

`align_turns.py` reports speaker count before and after and how many words moved
to a different speaker. Do not score its RTTM with `compare.py` as if it were a
full diarization: it only covers word spans, so silence counts as missed speech
and the DER looks terrible for a reason that has nothing to do with labels.

## Measured 2026-12-07

Two 90s Brekete clips, Scribe 3 with word timestamps, pyannote 3.1 on CPU:

| clip | shape | Scribe | pyannote | pyannote union |
| --- | --- | --- | --- | --- |
| `brekete-mixed-1490` | one speaker telling a story | 1 spk, 16 turns | 1 spk, 2 turns | 89.5s |
| `brekete-wordgame-6950` | host and caller back and forth | 6 spk, 45 turns | 2 spk, 28 turns | 77.0s |

On the wordgame clip Scribe's six labels were two dominant voices (24.6s and
24.1s) plus four fragments under 4s. Applying pyannote turns to Scribe's words
moved 72 of 222 words (32%) and folded every fragment label into one of the two
voices. That is the evidence that pyannote groups speakers better here: Scribe
over-clusters expressive Pidgin into throwaway labels. The systems still disagree
on 35 of the 93 words Scribe gave its second voice, so this is a grouping
difference, not proof that pyannote is right word for word.

Two costs to keep in mind. pyannote labels 77s of the 90s clip as speech with
16s of overlap, while Scribe's words cover only 55s, so standing alone on noisy
field audio pyannote counts music and crosstalk as turns. And it ran at 1.8x to
2.4x real time on this CPU (159s and 212s for 90s), which is why it belongs in
post-processing, not the live path. Scribe exposes no speaker-count control in
our integration; pyannote accepts `--num-speakers`, which is how a known panel
size could be forced.

The head-to-head DER on the wordgame clip was 62.7% with Scribe as reference
(35.8% false alarm, 21.7% confusion) but that is mostly the 6 vs 2 label-set
mismatch, not accuracy. One hand-labelled 90s RTTM is still the next step.

## Ground truth

There is none in the repo. `eval/golden/transcripts/` holds plain text and the
Brekete consensus file states there is no human transcript. A real DER number
needs one 90s clip labelled by hand into turns, saved as RTTM:

```
SPEAKER clip 1 0.000 4.250 <NA> <NA> SPEAKER_00 <NA> <NA>
SPEAKER clip 1 4.250 2.100 <NA> <NA> SPEAKER_01 <NA> <NA>
```

Until then the benchmark answers "do the two systems disagree, and where" not
"which one is more accurate".

## Costs and limits

- pyannote runs locally on CPU. No GPU here, so expect 1.8x to 2.4x real time per
  clip, which rules it out of the live path.
- Scribe runs cost credits. `scribe_words.mjs` caps at 180s, requires `--yes`,
  and needs `ELEVENLABS_API_KEY`.
- Word timestamps from Scribe are the shared clock: pyannote turns are aligned to
  the same audio, so both RTTMs are directly comparable.
