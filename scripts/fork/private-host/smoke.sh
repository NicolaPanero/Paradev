#!/usr/bin/env bash
set -euo pipefail
prefix=$(realpath "$1")
tests=$(cd "$(dirname "$0")" && pwd)
scratch=$(mktemp -d)
export HOME="$scratch/user"
mkdir -p "$HOME/repo"
git -C "$HOME/repo" init -q
echo base > "$HOME/repo/tracked"
git -C "$HOME/repo" add tracked
git -C "$HOME/repo" -c user.email=smoke@localhost -c user.name=Smoke commit -qm base
"$prefix/lib/node" -e 'const p=process.argv[1];require(p+"/better-sqlite3")(":memory:").close();require(p+"/node-pty").spawn("/bin/true",[]);require(p+"/@parcel/watcher")' "$prefix/lib/node_modules"
"$prefix/bin/txcript-cli" --version
"$prefix/bin/txcript-transfer" capabilities
start() {
  "$prefix/bin/paradev-private-host" serve https://smoke.example.ts.net > "$scratch/host.log" 2>&1 &
  pid=$!
  for _ in {1..100}; do
    if "$prefix/lib/node" -e 'const http=require("node:http");http.get({host:"127.0.0.1",port:48270,headers:{Host:"smoke.example.ts.net"}},r=>process.exit(r.statusCode===200?0:1)).on("error",()=>process.exit(1))'; then return; fi
    if ! kill -0 "$pid" 2>/dev/null; then cat "$scratch/host.log"; return 1; fi
    sleep 0.1
  done
  cat "$scratch/host.log"
  return 1
}
start
trap 'kill "$pid" 2>/dev/null || true' EXIT
"$prefix/lib/node" "$tests/smoke.mjs" "$prefix" "$HOME/repo"
identity=$(cat "$HOME/.paradev-private/identity")
kill "$pid"
wait "$pid" || true
start
test "$identity" = "$(cat "$HOME/.paradev-private/identity")"
"$prefix/lib/node" "$tests/smoke.mjs" "$prefix" "$HOME/repo"
ps -eo rss,comm | sort -rn | head -8
du -sh "$prefix" "$HOME/.paradev-private"
