#!/usr/bin/env bash
# launch.sh - build and start entire stack with health/wait checks
set -euo pipefail

##############################
# Configurable variables
##############################
WAIT_SERVICES="${WAIT_SERVICES:-mongodb:27017,rabbitmq:5672,redis:6379}"
WAIT_TIMEOUT="${WAIT_TIMEOUT:-120}"  # seconds
DOCKER_COMPOSE_FILE="${DOCKER_COMPOSE_FILE:-docker-compose.yml}"

##############################
# Step 1: Build docker images
##############################
echo "[launch] Building docker images..."
docker compose -f "$DOCKER_COMPOSE_FILE" build

##############################
# Step 2: Start services in detached mode
##############################
echo "[launch] Starting all services in detached mode..."
docker compose -f "$DOCKER_COMPOSE_FILE" up -d

##############################
# Step 3: Wait for dependent services
##############################
wait_for_services() {
    python3 - <<'PY'
import os, socket, sys, time

services = []
for s in os.environ.get("WAIT_SERVICES", "").split(","):
    s = s.strip()
    if not s:
        continue
    if ":" in s:
        host, port = s.split(":", 1)
        try:
            services.append((host, int(port)))
        except ValueError:
            print(f"Invalid port in service entry: {s}", file=sys.stderr)
            sys.exit(2)
    else:
        print(f"Invalid service entry: {s}", file=sys.stderr)
        sys.exit(2)

timeout = int(os.environ.get("WAIT_TIMEOUT", "120"))
start = time.time()

for host, port in services:
    while True:
        try:
            sock = socket.create_connection((host, port), timeout=2)
            sock.close()
            print(f"[wait] {host}:{port} is available")
            break
        except Exception:
            if time.time() - start > timeout:
                print(f"[wait] Timeout waiting for {host}:{port} after {timeout}s", file=sys.stderr)
                sys.exit(1)
            time.sleep(1)
PY
}

echo "[launch] Waiting for required services to become available..."
export WAIT_SERVICES WAIT_TIMEOUT
wait_for_services
echo "[launch] All required services are reachable!"

##############################
# Step 4: Show logs for backend
##############################
echo "[launch] Showing backend logs (Ctrl+C to exit)..."
docker compose -f "$DOCKER_COMPOSE_FILE" logs -f backend
