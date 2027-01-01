#!/bin/sh
# Put the fridge on a Fly.io Sprite. Run from a laptop signed in with `fly auth login`.
#
#   FLY_ORG=my-org sh scripts/deploy.sh            first time and every update
#
# What it does, in order: makes the Sprite if there is none, copies this folder
# in, registers the web server as the Sprite's "http" service, opens its URL to
# the public, caps what the Sprite may spend, and sets the night round.
# Connectors (GitHub, and a model: Gemini, OpenRouter or both) are added once in
# the Fly.io dashboard and granted to Sprites whose name starts with "leftovers".
set -eu
export COPYFILE_DISABLE=1   # macOS: keep resource forks out of the tarball

ORG="${FLY_ORG:?set FLY_ORG to your Fly.io organization slug}"
SPRITE="${SPRITE:-leftovers}"
OWNER="${LEFTOVERS_OWNER:-}"          # whose fridge the night round looks after
LIMIT="${SPEND_LIMIT:-1.5}"           # dollars a month of compute, at most: the Sprite stops there
HOME_DIR=/home/sprite/leftovers
cd "$(dirname "$0")/.."

say() { printf '\n== %s\n' "$*"; }

if ! fly sprites info -o "$ORG" "$SPRITE" >/dev/null 2>&1; then
  say "creating sprite $SPRITE"
  fly sprites create -o "$ORG" "$SPRITE" --skip-console
fi

say "copying the code"
TAR="$(mktemp -t leftovers.XXXXXX).tgz"
tar czf "$TAR" --exclude ./data --exclude ./.git --exclude ./film --exclude ./node_modules --exclude ./notes .
fly sprites file push -o "$ORG" -s "$SPRITE" "$TAR" /tmp/leftovers.tgz
rm -f "$TAR"
fly sprites exec -o "$ORG" -s "$SPRITE" --timeout 5m -- sh -lc "sudo mkdir -p $HOME_DIR && sudo chown -R sprite:sprite $HOME_DIR && tar xzf /tmp/leftovers.tgz -C $HOME_DIR && mkdir -p $HOME_DIR/data && (node --version || (curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs && node --version))"

say "registering the web server"
fly sprites services register -o "$ORG" "$SPRITE" http --port 8080 --restart always --cwd "$HOME_DIR" \
  -e "LEFTOVERS_OWNER=$OWNER" -e "LEFTOVERS_MODEL_EFFORT=low" -- node server.mjs

say "restarting it on the new code"
fly sprites exec -o "$ORG" -s "$SPRITE" -- sprite-env services restart http >/dev/null

say "opening the URL to everyone"
fly sprites config update -o "$ORG" "$SPRITE" --url-auth public

say "capping the spend at \$$LIMIT a month"
fly sprites spend-limit set -o "$ORG" "$SPRITE" "$LIMIT"

say "setting the night round (21:30 UTC)"
fly sprites automations create -o "$ORG" "$SPRITE" night-round \
  --cron '30 21 * * *' --timezone UTC --exec --after sleep_if_woken --timeout 5m \
  -- /bin/sh -lc "cd $HOME_DIR && LEFTOVERS_OWNER=$OWNER node rounds.mjs >> data/night.log 2>&1" || true

say "done"
fly sprites url -o "$ORG" "$SPRITE"
