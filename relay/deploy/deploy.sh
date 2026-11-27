#!/usr/bin/env bash
# Puts the relay on the VPS: relay/server.mts (as server.mjs), its one dependency (ws, copied from this checkout's node_modules: plain JavaScript),
# the systemd unit and Caddy's config. `relay/deploy/deploy.sh root@149.104.121.102 [--setup]`.
set -euo pipefail
HOST="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
SSH=(ssh -o BatchMode=yes "$HOST")
if [[ "${2:-}" == "--setup" ]]; then "${SSH[@]}" 'bash -s' < "$HERE/setup.sh"; fi
# Ubuntu's Node is built without TypeScript type stripping: the server goes as plain JavaScript (TypeScript's own transpiler).
BUILD="$(mktemp -d)"; trap 'rm -rf "$BUILD"' EXIT
mkdir -p "$BUILD/relay" "$BUILD/node_modules"
node -e 'const ts=require(process.argv[1]+"/node_modules/typescript");const fs=require("fs");const src=fs.readFileSync(process.argv[1]+"/relay/server.mts","utf8");
  fs.writeFileSync(process.argv[2],ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText)' "$ROOT" "$BUILD/relay/server.mjs"
cp "$ROOT/relay/package.json" "$BUILD/relay/"; cp -R "$ROOT/node_modules/ws" "$BUILD/node_modules/"
COPYFILE_DISABLE=1 tar -C "$BUILD" -cz relay/server.mjs relay/package.json node_modules/ws | "${SSH[@]}" '
  set -e; t=$(mktemp -d); tar -C "$t" -xz
  rm -f /opt/sinko-relay/server.mts; install -m 644 "$t/relay/server.mjs" "$t/relay/package.json" /opt/sinko-relay/
  rm -rf /opt/sinko-relay/node_modules; mkdir -p /opt/sinko-relay/node_modules; cp -r "$t/node_modules/ws" /opt/sinko-relay/node_modules/
  chown -R root:root /opt/sinko-relay; rm -rf "$t"'
scp -q -o BatchMode=yes "$HERE/sinko-relay.service" "$HOST:/etc/systemd/system/sinko-relay.service"
scp -q -o BatchMode=yes "$HERE/Caddyfile" "$HOST:/etc/caddy/Caddyfile"
"${SSH[@]}" 'systemctl daemon-reload && systemctl enable --now sinko-relay && systemctl restart sinko-relay && systemctl reload caddy || systemctl restart caddy
  sleep 1; systemctl is-active sinko-relay caddy; curl -s http://127.0.0.1:8787/health; echo'
