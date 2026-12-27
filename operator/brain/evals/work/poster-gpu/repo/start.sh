#!/bin/bash
set -e
cd "$(dirname "$0")"
if ! command -v nvidia-smi >/dev/null; then
  echo "error: no NVIDIA GPU found (nvidia-smi is missing). PosterForge has no CPU mode." >&2
  exit 1
fi
if ! command -v docker >/dev/null; then
  echo "error: Docker is not installed." >&2
  exit 1
fi
docker compose up --detach
