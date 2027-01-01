#!/bin/sh
# The taster: a second Sprite that the fridge may call, and nothing else may.
#
#   FLY_ORG=my-org sh scripts/deploy-taster.sh
#
# It gets the taste code and nothing more: no connectors are granted to it
# (its name does not start with "leftovers"), and its service has no public URL.
# The fridge reaches it over the Sprites private network through one grant.
set -eu

ORG="${FLY_ORG:?set FLY_ORG to your Fly.io organization slug}"
FRIDGE="${SPRITE:-leftovers}"
TASTER="${TASTER:-taster-for-leftovers}"
HOME_DIR=/home/sprite/taster
cd "$(dirname "$0")/.."

say() { printf '\n== %s\n' "$*"; }

if ! fly sprites info -o "$ORG" "$TASTER" >/dev/null 2>&1; then
  say "creating sprite $TASTER"
  fly sprites create -o "$ORG" "$TASTER" --skip-console
fi

say "copying the taste code"
TAR="$(mktemp -t taster.XXXXXX).tgz"
tar czf "$TAR" taster.mjs lib/taste.mjs package.json
fly sprites file push -o "$ORG" -s "$TASTER" "$TAR" /tmp/taster.tgz
rm -f "$TAR"
fly sprites exec -o "$ORG" -s "$TASTER" --timeout 5m -- sh -lc "sudo mkdir -p $HOME_DIR && sudo chown -R sprite:sprite $HOME_DIR && tar xzf /tmp/taster.tgz -C $HOME_DIR && node --version && git --version && (python3 --version || true) && (go version || true)"

say "registering the taste service (private)"
fly sprites services register -o "$ORG" "$TASTER" taste --port 8090 --restart always --cwd "$HOME_DIR" -e PORT=8090 -- node taster.mjs

say "labels, and the one grant"
fly sprites labels add -o "$ORG" "$FRIDGE" fridge || true
fly sprites labels add -o "$ORG" "$TASTER" taster || true
fly sprites grants create -o "$ORG" fridge-may-taste --service taste --source-label fridge --target-label taster || true

say "done: on the fridge, set LEFTOVERS_TASTER=http://taste--$TASTER.sprite.internal/taste"
