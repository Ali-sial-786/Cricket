#!/usr/bin/env bash
# The merge gate: npm test, smoke, a match through every scene, XR, and (with BASE_ROOT) the cost compare; a short summary at the end.
#
#   tools/harness/scenarios/gate.sh [outDir]                         (the tree this script is in)
#   BASE_ROOT=/path/to/base tools/harness/scenarios/gate.sh [outDir]  (+ cost: base vs this tree)
#
# env: BASE_ROOT (the tree to compare costs against, e.g. a worktree of main), RUNS=2 (cost compare runs per
#   side), GPU=1 (also the GPU proxy compare, ~5 min more), SKIP_TESTS=1. One browser at a time throughout.
# Exit status: 0 when tests pass, SMOKE ok=3/3 with no page errors, the match gets to its end with none, and XR has no errors and is in VR.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
out="${1:-$repo/tools/harness/out/gate}"
mkdir -p "$out"
cd "$repo"
t0=$(date +%s)
status=0
stamp() { echo "[gate $(( $(date +%s) - t0 )) s] $*"; }

if [ "${SKIP_TESTS:-0}" != "1" ]; then
  stamp "npm test"
  npm test > "$out/test.txt" 2>&1
  tests_rc=$?
  tests_line="tests: $(grep -E '^# (pass|fail) ' "$out/test.txt" | tr '\n' ' ')($([ $tests_rc = 0 ] && echo PASS || echo FAIL))"
  [ $tests_rc = 0 ] || status=1
else tests_line="tests: skipped"; fi

stamp "smoke"
SEED="${SMOKE_SEED:-1}" node tools/harness/run.mjs tools/harness/scenarios/smoke.mjs "$out/smoke" > "$out/smoke.txt" 2>&1   # seeded: the same balls every gate (SMOKE_SEED=<n> to vary)
smoke_line="$(grep -E '^SMOKE:' "$out/smoke.txt" || echo 'SMOKE: no result')"
echo "$smoke_line" | grep -q 'errlines=0 ok=3/3' || status=1

stamp "scenes"
node tools/harness/run.mjs tools/harness/scenarios/scenes.mjs "$out/scenes" > "$out/scenes.txt" 2>&1
scenes_line="$(grep -E '^SCENES:' "$out/scenes.txt" || echo 'SCENES: no result')"
echo "$scenes_line" | grep -q 'errlines=0 end=result' || status=1

stamp "xr"
XR=1 node tools/harness/run.mjs tools/harness/scenarios/xr.mjs "$out/xr" > "$out/xr.txt" 2>&1
xr_line="$(grep -E '^XR:' "$out/xr.txt" || echo 'XR: no result')"
xr_err="$(grep -E '^errors ' "$out/xr.txt" | cut -c1-300 || true)"
echo "$xr_line" | grep -q 'errors=0 presenting=true inXR=true views=2' || status=1

cost_line="cost: not run (set BASE_ROOT)"
if [ -n "${BASE_ROOT:-}" ]; then
  stamp "cost compare (RUNS=${RUNS:-2})"
  RUNS="${RUNS:-2}" node tools/harness/scenarios/cost.mjs "$out/cost" > "$out/cost.txt" 2>&1
  cost_line="$(grep -E '^COSTDELTA:' "$out/cost.txt" || echo 'COSTDELTA: no result')"
  if [ "${GPU:-0}" = "1" ]; then
    stamp "gpu compare"
    RUNS="${RUNS:-2}" node tools/harness/scenarios/gpu.mjs "$out/gpu" > "$out/gpu.txt" 2>&1
  fi
fi

echo
echo "==== gate summary ($(( $(date +%s) - t0 )) s, outputs in $out) ===="
echo "$tests_line"
echo "$smoke_line"
grep -E '^\{"mode"' "$out/smoke.txt" | sed 's/^/  /'
echo "$scenes_line"
echo "$xr_line"
[ -n "$xr_err" ] && echo "  $xr_err"
echo "$cost_line"
if [ -n "${BASE_ROOT:-}" ] && [ -f "$out/cost/table.txt" ]; then
  grep -E '^(metric|draws \(GL|draws, stereo|program|GL calls, mono|.*min-of-runs|deterministic)' "$out/cost/table.txt" | sed 's/^/  /'
fi
[ "${GPU:-0}" = "1" ] && [ -f "$out/gpu/table.txt" ] && grep -E ' all ' "$out/gpu/table.txt" | sed 's/^/  gpu /'
echo "GATE: $([ $status = 0 ] && echo PASS || echo FAIL)"
exit $status
