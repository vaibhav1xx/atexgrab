FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Non-root user (required by Hugging Face Spaces and safer on Render/Cloud Run)
RUN useradd -m -u 1000 appuser
USER appuser

ENV HOME=/home/appuser \
    PATH=/home/appuser/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    DOWNLOADS_DIR=/tmp/atexgrab_downloads \
    PORT=7860

WORKDIR /app

COPY --chown=appuser:appuser backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --upgrade -r backend/requirements.txt

COPY --chown=appuser:appuser backend ./backend
COPY --chown=appuser:appuser frontend ./frontend
RUN mkdir -p /tmp/atexgrab_downloads

EXPOSE 7860

CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
