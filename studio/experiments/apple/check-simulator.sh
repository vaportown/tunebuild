#!/bin/bash
# Run headlessly in a new device set. Never use an operator's booted phone.
set -eu
if [[ $# != 4 ]]; then
  echo 'Run bash check-simulator.sh Studio.html /path/to/output device-type runtime' >&2
  exit 2
fi
export DEVELOPER_DIR=${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}
bash "$(dirname "$0")/build.sh" simulator-check "$1" "$2"
out=$(cd "$2" && pwd -P)
devices=$(mktemp -d "$out/Devices.XXXXXXXX")
simulator() {
  xcrun simctl --set "$devices" "$@"
}
id=$(simulator create 'TuneBuild check' "$3" "$4")
cleanup() {
  simulator shutdown "$id" >/dev/null 2>&1 || true
  simulator delete "$id"
}
trap cleanup EXIT

bundle=build.tune.studio.check
simulator bootstatus "$id" -b > "$out/boot.log"
simulator install "$id" "$out/SimulatorCheck/TuneBuild.app"
container=$(simulator get_app_container "$id" "$bundle" data)
simulator launch "$id" "$bundle"
for attempt in {1..60}; do
  if [[ -f "$container/tmp/verified" ]]; then
    result=$(cat "$container/tmp/verified")
    echo "$result"
    [[ "$result" == Passed ]] || exit 1
    simulator io "$id" screenshot "$out/iphone.png"
    exit 0
  fi
  sleep 1
done
echo 'The simulator did not report a result in 60 seconds.' >&2
exit 1
