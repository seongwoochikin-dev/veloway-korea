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

run_recorded_flow() {
  local recording_name="$1"
  shift
  start_recording "$recording_name"
  APP_ID=kr.co.ridekr.app.e2e node scripts/maestro-run.mjs "$@"
  stop_recording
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
: > gateway-e2e.log
start_gateway
pnpm e2e:android:build --install-only

run_recorded_flow ridekorea-e2e-smoke.mp4 .maestro/smoke.yml
run_recorded_flow ridekorea-e2e-route-design.mp4 .maestro/route-design.yml
run_recorded_flow ridekorea-e2e-gpx-share.mp4 .maestro/gpx-share.yml
run_recorded_flow ridekorea-e2e-authenticated.mp4 .maestro/authenticated.yml

curl -fsS -X POST http://127.0.0.1:4100/__e2e/mode/no-route
run_recorded_flow ridekorea-e2e-no-route.mp4 .maestro/route-no-result.yml
curl -fsS -X POST http://127.0.0.1:4100/__e2e/mode/timeout
run_recorded_flow ridekorea-e2e-timeout.mp4 .maestro/route-timeout.yml

stop_gateway
run_recorded_flow ridekorea-e2e-gateway-unavailable.mp4 .maestro/gateway-unavailable.yml
start_gateway
run_recorded_flow ridekorea-e2e-gateway-recovery.mp4 .maestro/gateway-recovery.yml
