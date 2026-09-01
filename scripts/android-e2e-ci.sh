#!/usr/bin/env bash

set -euo pipefail

gateway_pid=""
record_pid=""
record_file=""

stop_recording() {
  if [[ -z "$record_pid" ]]; then
    return
  fi

  adb shell pkill -INT screenrecord >/dev/null 2>&1 || true
  wait "$record_pid" >/dev/null 2>&1 || true
  adb pull "/sdcard/$record_file" ".artifacts/$record_file" >/dev/null 2>&1 || true
  record_pid=""
  record_file=""
}

start_recording() {
  record_file="$1"
  adb shell screenrecord --time-limit 180 "/sdcard/$record_file" >/dev/null 2>&1 &
  record_pid=$!
}

stop_gateway() {
  if [[ -z "$gateway_pid" ]]; then
    return
  fi

  kill "$gateway_pid" >/dev/null 2>&1 || true
  wait "$gateway_pid" >/dev/null 2>&1 || true
  gateway_pid=""
}

cleanup_e2e() {
  stop_recording
  stop_gateway
}

wait_for_gateway() {
  for _attempt in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:4100/health; then
      return 0
    fi
    sleep 1
  done

  echo "Routing fixture did not become healthy within 30 seconds." >&2
  return 1
}

start_gateway() {
  node scripts/e2e-routing-fixture.mjs >> gateway-e2e.log 2>&1 &
  gateway_pid=$!
  wait_for_gateway
}

trap cleanup_e2e EXIT

mkdir -p .artifacts
docker network inspect ridekorea-local >/dev/null 2>&1 || \
  docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 ridekorea-local
pnpm supabase:start
pnpm supabase:reset

: > gateway-e2e.log
start_gateway
echo "Disk space before the native Android build:"
df -h /
pnpm e2e:android:build

start_recording ridekorea-e2e-main.mp4
APP_ID=kr.co.ridekr.app.e2e node scripts/maestro-run.mjs \
  .maestro/smoke.yml \
  .maestro/route-design.yml \
  .maestro/gpx-share.yml \
  .maestro/authenticated.yml
stop_recording

start_recording ridekorea-e2e-failures.mp4
curl -fsS -X POST http://127.0.0.1:4100/__e2e/mode/no-route
APP_ID=kr.co.ridekr.app.e2e node scripts/maestro-run.mjs .maestro/route-no-result.yml
curl -fsS -X POST http://127.0.0.1:4100/__e2e/mode/timeout
APP_ID=kr.co.ridekr.app.e2e node scripts/maestro-run.mjs .maestro/route-timeout.yml

stop_gateway
APP_ID=kr.co.ridekr.app.e2e node scripts/maestro-run.mjs .maestro/gateway-unavailable.yml
start_gateway
APP_ID=kr.co.ridekr.app.e2e node scripts/maestro-run.mjs .maestro/gateway-recovery.yml
stop_recording
