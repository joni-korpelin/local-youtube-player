#!/bin/bash
# Keeps the party going: double-click this file, or run ./start-party.command in Terminal.
#
# As long as its window is open, the Mac doesn't fall asleep and the app is started again if it stops.
# If the app is already running somewhere else, this waits and takes over when that one stops.
# Closing the lid still puts the Mac to sleep. Stop with Ctrl+C.

cd "$(dirname "$0")" || exit 1
export PORT="${PORT:-8080}"

say() { echo "$(date +%H:%M)  $*"; }
is_running() { curl -s -o /dev/null -m 3 "http://localhost:$PORT/"; }

if ! command -v node >/dev/null; then
  echo "Node.js is missing. Install it from https://nodejs.org and try again."
  exit 1
fi

# Also when the window is closed: the app has to be stopped from here, or it would live on unseen.
server=
stop() {
  trap '' INT TERM HUP
  if [ -n "$server" ]; then
    kill "$server" 2>/dev/null
    wait "$server" 2>/dev/null
  fi
  say "Stopped. The Mac may sleep again."
  exit 0
}
trap stop INT TERM HUP

caffeinate -i -s -w $$ &
say "Keeping this Mac awake. Leave this window open, the lid open and the charger in."

waiting=
while true; do
  if is_running; then
    [ -n "$waiting" ] || say "The app is already running. It will be started here if it stops."
    waiting=yes
    sleep 2
    continue
  fi
  waiting=
  say "Starting the app."
  node server.js &
  server=$!
  wait "$server"
  server=
  say "The app stopped. Starting it again in 2 seconds, or press Ctrl+C."
  sleep 2
done
