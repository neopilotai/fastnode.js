# Dist Baseline (Phase 0)

Recorded: 2026-12-17 · Commit `38fdd6d0` · Version `3.0.261211-rc`
Regenerate: `pnpm build && node scripts/dist-sizes.ts` (JSON: `--json`)

## Totals

- **3.50 MB across 342 files** in `dist/` (obuild reports 3.67 MB incl. `.d.mts` counting differences)
- Full machine-readable snapshot: `.tmp/dist-sizes-baseline.json` (gitignored, regenerate after each build)

## Size distribution by output area

| Area | Size | Files | Contents |
| --- | --- | --- | --- |
| `_libs/` | 2106.8 KB | 60 | Externalized dependency type bundles (`.d.mts`) |
| `_build/` | 749.0 KB | 12 | Build engine chunks (plugins, virtual templates, bundler adapters) |
| `_chunks/` | 180.1 KB | 8 | Shared build chunks (`nitro*.mjs`) |
| `_presets.mjs` | 109.3 KB | 1 | Preset registry |
| `types/` | 106.1 KB | 2 | Public type declarations |
| `runtime/_libs/` | 55.5 KB | 13 | Bundled runtime dependency chunks |
| `cli/_chunks/` | 43.1 KB | 14 | CLI-only chunks |
| `runtime/internal/` (+ subdirs) | ~165 KB | ~95 | Runtime entries: error (32 KB), telemetry (21 KB), vite (17 KB), routes (12 KB), etc. |
| `runtime/virtual/` | 9.2 KB | 46 | Virtual module templates |
| `presets/*/runtime/` | ~30 KB total | ~90 | Per-preset runtime entries |
| `_dev.mjs`, `_scan-watch.mjs`, `_common.mjs`, `_import.mjs`, `_runtime.mjs`, `_assets-import.mjs`, `_request.mjs`, `_usage.mjs` | ~25 KB | 8 | Root shared chunks |

## Chunk naming rules (from `build.config.ts`)

- `_`-prefixed chunk names emit as `[name].mjs` at `dist/` root.
- `rolldown-runtime` → `_common.mjs`.
- Pure `node_modules`/`shims` chunks → `_libs/<pkg>.mjs` (main bundle) or `runtime/_libs/<pkg>.mjs` (runtime bundle), names truncated at 30 chars.
- CLI-only chunks → `cli/_chunks/[name].mjs`.
- Bundler-adapter chunks → `_build/vite.[name].mjs`, `_build/rolldown.mjs`, `_build/rollup.mjs`.
- `src/dev` + `src/runtime` chunks → `_dev.mjs`; `src/presets` → `_presets.mjs`; `src/build`+`src/presets`+`src/utils` → `_build/shared.mjs`.
- Runtime bundle chunks → `runtime/_chunks/[name].mjs`.
- Regex-based `codeSplitting.groups` match `src/build/(plugins|virtual|\w+.ts)` → `_build/common` and `src/utils/` → `_chunks/utils` — **fragile to directory refactors** (see TODO Phase 4).

## dist-diff baseline

`node scripts/dist-diff.ts` (vs published `nitro@3.0.261211-rc`) reports 10 changed files — all attributable to post-release commits on `main` (e.g. `scanAndSyncOptions` refactor). Per-file patches in `.tmp/diff/`, full patch in `.tmp/diff.patch` (gitignored).

Gate status at baseline: `pnpm lint` ✅ (2 pre-existing triple-slash warnings in `package/exports/*.d.mts`), `pnpm stub` ✅, `pnpm typecheck` ✅.
