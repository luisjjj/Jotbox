FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models \
    HF_HUB_DISABLE_TELEMETRY=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libsndfile1 ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY worker/diarizer/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY eval/diarization/diarize.py ./diarize.py
COPY worker/diarizer/main.py ./main.py

RUN mkdir -p /models

CMD ["python", "main.py"]
