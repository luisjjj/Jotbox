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
  "torch==2.8.0" "torchaudio==2.8.0" "pyannote.audio==3.4.0"
```

Pin torch and torchaudio together. pyannote.audio 3.4 imports
`torchaudio.AudioMetaData`, which torchaudio removed in 2.9, so 2.8.0 is the
newest pair that works; a newer torch already breaks the import. pyannote.audio
4.x also pulls `torchcodec`, which wants FFmpeg shared libraries on Windows; 3.4
keeps the torchaudio path and the 3.1 pipeline. Leave out
`--only-binary=:all:` here: `docopt` ships only as source and builds in seconds.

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

The same steps are wired as `npm run eval:diar:pyannote`, `npm run eval:diar:scribe`
and `npm run eval:diar:compare`, with extra arguments after `--`.

`align_turns.py` reports speaker count before and after and how many words moved
to a different speaker. Do not score its RTTM with `compare.py` as if it were a
full diarization: it only covers word spans, so silence counts as missed speech
and the DER looks terrible for a reason that has nothing to do with labels.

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

- pyannote runs locally on CPU. No GPU here, so expect roughly real time or
  slower per clip.
- Scribe runs cost credits. `scribe_words.mjs` caps at 180s, requires `--yes`,
  and needs `ELEVENLABS_API_KEY`.
- Word timestamps from Scribe are the shared clock: pyannote turns are aligned to
  the same audio, so both RTTMs are directly comparable.
