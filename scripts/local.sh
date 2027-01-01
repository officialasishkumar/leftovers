#!/bin/sh
# Restart the local fridge on port 8791 (keeps its process id in data/.pid).
cd "$(dirname "$0")/.."
mkdir -p data
[ -f data/.pid ] && kill "$(cat data/.pid)" 2>/dev/null
sleep 0.4
PORT=8791 nohup node server.mjs > data/server.log 2>&1 &
echo $! > data/.pid
sleep 1
tail -2 data/server.log
