# syntax=docker/dockerfile:1

# Deno is required by yt-dlp for full YouTube support (challenge solving via yt-dlp-ejs).
FROM denoland/deno:bin-2.9.8 AS deno

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DOWNLOADS_DIR=/downloads \
    DATA_DIR=/data \
    DENO_DIR=/tmp/deno

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg gosu ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# JavaScript runtime for yt-dlp (Deno is enabled by default in yt-dlp).
COPY --from=deno /deno /usr/local/bin/deno

RUN groupadd --gid 1000 app \
    && useradd --uid 1000 --gid app --create-home --shell /usr/sbin/nologin app

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY docker-entrypoint.sh /usr/local/bin/ytdlp-entrypoint
RUN chmod +x /usr/local/bin/ytdlp-entrypoint

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"]

ENTRYPOINT ["/usr/local/bin/ytdlp-entrypoint"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
