#!/usr/bin/env bash
# One-time setup in a fresh container: three.js for the game (repo root) and the WebXR emulator for XR scenarios.
# Playwright and Chromium come preinstalled in the cloud container (require('playwright') works from any directory).
set -e
cd "$(dirname "$0")/../.."
[ -d node_modules/three ] || npm ci --no-audit --no-fund
cd tools/harness
[ -d node_modules/iwer ] || npm install --no-audit --no-fund
echo "harness ready: node tools/harness/run.mjs tools/harness/scenarios/probe.mjs"
