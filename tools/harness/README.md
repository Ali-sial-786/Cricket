# Headless harness

Loads the game in Chromium with software GL (SwiftShader), with frames stepped by hand, and runs a scenario
script against `window.__game`. Not part of the site (Pages deploys only `index.html`, `src/`, `assets/`
and what keeps the game on the device: see `tools/site/`).

    tools/harness/setup.sh                                   # once per container
    node tools/harness/run.mjs tools/harness/scenarios/probe.mjs /tmp/out
    GAME_ROOT=/path/to/worktree node tools/harness/run.mjs <scenario> <out>   # another tree
    XR=1 node tools/harness/run.mjs <scenario> <out>         # with the IWER WebXR emulator (Quest 3, stereo)

The scenario API and the page hooks (`__step`, `__cam`, `__camOff`, `__simT`) are described at the top of
`run.mjs`. Scenarios live in `scenarios/`; older ones in `tools/harness_scenarios/` use the same API.

Gate scenarios (run before every merge): see `scenarios/README.md`.
Pictures at Quest 3 eye resolution: `export const width = 2064, height = 2208` and a ~96-104° vertical fov.
