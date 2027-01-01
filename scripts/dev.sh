#!/bin/sh
# Run the fridge on a laptop. Off a Sprite there are no connectors, so this
# borrows your own GitHub login and a model key from your environment.
#   LEFTOVERS_MODEL_KEY   a key for an OpenAI-compatible endpoint (optional)
#   LEFTOVERS_MODEL_BASE  that endpoint's base URL
cd "$(dirname "$0")/.."
: "${LEFTOVERS_GITHUB_TOKEN:=$(gh auth token 2>/dev/null)}"
export LEFTOVERS_GITHUB_TOKEN
export PORT="${PORT:-8080}"
exec node server.mjs
