# ---------- builder stage ----------
FROM python:3.12.0-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=off

# Install build deps for wheels
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential curl ca-certificates git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy only requirements first to leverage docker cache
COPY requirements.txt .

# Ensure pip/setuptools/wheel up-to-date, build wheels into /wheels
RUN python -m pip install --upgrade pip setuptools wheel \
 && pip wheel --wheel-dir=/wheels -r requirements.txt

# Copy project files
COPY . .

# ---------- final/runtime stage ----------
FROM python:3.12.0-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Minimal runtime deps
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates bash \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN useradd --create-home --shell /bin/bash appuser

WORKDIR /app

# Copy wheels and app from builder
COPY --from=builder /wheels /wheels
COPY --from=builder /app /app

# Install runtime dependencies from wheelhouse
RUN python -m pip install --upgrade pip \
 && pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt \
 && rm -rf /wheels



RUN chown -R appuser:appuser /app


USER appuser

EXPOSE 8000

# Healthcheck expects a /health route (see snippet below)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://127.0.0.1:8000/health || exit 1


# Default command: production-ready with Gunicorn + Uvicorn workers.
# This can be overridden to run celery by docker-compose 'command' or 'entrypoint'.
CMD ["gunicorn", "-k", "uvicorn.workers.UvicornWorker", \
     "-w", "4", \
     "-b", "0.0.0.0:8000", \
     "api.main:app", \
     "--access-logfile", "-", \
     "--error-logfile", "-"]
