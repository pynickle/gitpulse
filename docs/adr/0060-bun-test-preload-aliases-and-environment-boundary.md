# Preload Bun test aliases and bound the root test environment

Root tests run through `bun test --parallel tests` with `bunfig.toml` preloading `tests/preload.ts`, which registers `#shared/*`, `#server/utils/*`, `~/utils/*`, and `~/composables/*` aliases, pins `TZ=UTC`, and strips leak-prone host environment variables. Handling aliases in the test preload avoids both per-file `mock.module` alias shims and `tests/tsconfig.json` `paths` (which breaks `app/` and `server/` resolution under `bun test`), leaving `mock.module` solely for behavioral stubs.

The root suite's external environment boundary is intentionally narrow: `git >= 2.40` on `PATH` is the sole external CLI prerequisite, and tests must not depend on generated `.nuxt/` artifacts or Python. Browser extension tests run separately through `bun run extension:test`, and Flutter Android packaging script tests live in `flutter/tool/` under Flutter CI.
