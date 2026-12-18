# Architectural Refactoring & Modernization Plan: fastnode.js

This document outlines the architectural critique, target directory structure, configuration audit, and phased execution roadmap to scale the repository's maintainability, test performance, and developer experience.

---

## 1. Context & Identified Problem Statements

- **Application Type:** Universal Server Engine, Compiler & Runtime Framework (Nitro v3 / `fastnode.js`).
- **Core Stacks:** Node.js `>=22.22.0`, TypeScript 7.x, `pnpm` workspaces, `h3`, `srvx`, `rou3`, `obuild` (Rolldown), `crossws`, `unenv`.
- **Primary Bottlenecks:**
  1. **Shared Mutable Test State:** Tests in `test/tests.ts` (46 KB monolith) mutate `test/fixture/` in-place and share `test/.tmp`, forcing serialized builder runs and breaking Windows CI.
  2. **Flat Test Dumping Ground:** Over 115 test files reside flat in `test/unit/` with zero domain separation.
  3. **Compiler vs. Runtime Isolation Leak:** `src/runtime/` (which executes on V8 edge isolates without Node.js) and `src/compiler/` share a single `tsconfig.json` without compile-time boundary enforcement.
  4. **Fragile Regex Chunking:** `build.config.ts` relies on regexes matching internal path strings (`/src[/\\](build[/\\](plugins|virtual|\w+\.ts))/`), making directory refactoring hazardous to distribution bundles.
  5. **Orphaned Export Stubs:** `package/exports/` contains tracked `.mjs` / `.d.mts` shims outside the primary `dist/` compilation lifecycle.

---

## 2. Target Directory Architecture

```text
fastnode.js/
├── tsconfig.base.json              # Shared base compiler options
├── tsconfig.json                   # Repo-wide check config (extends tsconfig.base.json)
│
├── src/
│   ├── index.ts                    # Canonical programmatic entry point
│   ├── builder.ts                  # Public build facade
│   ├── vite.ts & rsbuild.ts        # Bundler plugins
│   │
│   ├── cli/                        # Node.js CLI commands
│   │   ├── commands/
│   │   └── index.ts
│   │
│   ├── compiler/                   # Build engine (formerly src/build/)
│   │   ├── bundlers/               # Adapters: rolldown, rollup, rspack, vite, unbundled
│   │   ├── virtual/                # VFS templates (#nitro/virtual/*)
│   │   ├── plugins/                # Compilation plugins (unenv, wasm, raw, externals)
│   │   ├── assets/                 # Asset extraction and compression
│   │   └── chunks.ts               # Semantic chunk grouping
│   │
│   ├── core/                       # Orchestration & Context
│   │   ├── nitro.ts                # NitroContext lifecycle, VFS store, hooks
│   │   ├── config/                 # Loaders (c12), defaults, resolvers
│   │   ├── scanner/                # FS discovery (routes, middleware, plugins, tasks)
│   │   └── routing/                # rou3 routing tree compilation & rule dispatch
│   │
│   ├── dev/                        # Dev Server & Watcher
│   │   ├── worker/                 # Worker process lifecycle & env-runner bridge
│   │   ├── error/                  # Dev overlay, hydration, auto-recovery
│   │   └── server.ts               # H3 dev server & WebSocket proxy
│   │
│   ├── prerender/                  # Static generation & crawler
│   ├── presets/                    # Deployment platform adapters
│   │   ├── _shared/
│   │   ├── aws/
│   │   ├── cloudflare/
│   │   ├── node/
│   │   ├── vercel/
│   │   └── ...
│   │
│   ├── runtime/                    # Pure Universal Runtime (Target-Agnostic, Zero Node Deps)
│   │   ├── tsconfig.json           # Scoped WebWorker/DOM config (no @types/node)
│   │   ├── app/
│   │   ├── internal/               # Cache, Context, KV, Storage, Tasks
│   │   ├── services/               # SSR and static assets
│   │   └── entries/                # Platform entry wrappers
│   │
│   └── types/                      # Public & internal typings
│       ├── config/                 # Deconstructed config typings (<300 LOC each)
│       ├── hooks.ts
│       └── index.ts
│
└── test/
    ├── suites/                     # Deconstructed stateless test suites (from tests.ts)
    │   ├── http.suite.ts
    │   ├── storage.suite.ts
    │   ├── tasks.suite.ts
    │   └── websocket.suite.ts
    ├── fixtures/
    │   ├── base/                   # Read-only golden fixture
    │   └── minimal/
    ├── integration/                # Full preset build & execution tests
    ├── e2e/                        # Bundler dev/preview tests
    └── unit/                       # Partitioned unit tests
        ├── cli/
        ├── compiler/
        ├── core/
        ├── dev/
        ├── presets/
        ├── routing/
        ├── runtime/
        └── scanner/
```

---

## 3. Step-by-Step Phased Migration Roadmap

### Phase 0: Baseline Verification & Safety Gates
- [x] Snapshot current bundle outputs and exports using `scripts/dist-diff.ts`. (patches in `.tmp/diff/`, `.tmp/diff.patch`)
- [x] Document bundle size baselines and chunk distributions. (see `.agents/dist-baseline.md`, regenerate with `scripts/dist-sizes.ts`)
- [x] Ensure `pnpm lint`, `pnpm stub`, and `pnpm typecheck` pass cleanly.

### Phase 1: Test Suite Reorganization & Sandbox Isolation (Low Risk)
- [x] **Dynamic Temp Workspaces:** Refactor `test/fixture/` consumers to clone the fixture into isolated temporary directories (`test/.tmp/worker-${poolId}/`) per test worker. (`test/_fixture.ts` `cloneFixtureDir`/`workerTmpDir`; used by `setupTest`, `cloudflare-dev.test.ts`, vercel `vercel.json` writer)
- [x] **Deconstruct `test/tests.ts`:** Split the 46 KB test monolith into modular suites under `test/suites/` (`http.suite.ts`, `routing.suite.ts`, `static.suite.ts`, `compat.suite.ts`, `storage.suite.ts`, `runtime.suite.ts`, `errors.suite.ts`).
- [x] **Group `test/unit/` Files:** Organize 115+ flat unit tests into domain subfolders (`test/unit/cli/`, `compiler/`, `config/`, `core/`, `dev/`, `presets/`, `prerender/`, `routing/`, `runtime/`, `scanner/`, `scripts/`, `utils/`).
- [x] Update `vitest.config.ts` to include `test/**/*.test.ts` without path regressions. (already recursive — no change needed)
- [x] Verify test suite passes with `pnpm vitest run test/unit`. (122 files / 1361 tests pass; `node` + `nitro-dev` preset suites verified)

### Phase 2: Compiler/Runtime Boundary & Type Isolation (Low Risk)
- [x] Create `tsconfig.base.json` for repository-wide ESNext / strict settings.
- [x] Add `src/runtime/tsconfig.json` scoping `src/runtime/**/*` with `webworker` and `dom` lib, explicitly excluding `@types/node` (checked via new `pnpm typecheck:runtime`).
- [ ] Configure root `tsconfig.json` with TypeScript Project References linking compiler and runtime projects. (**won't fix** — investigated in Phase 5 follow-up: references require the referenced project to emit declarations (`composite`), but `nitro/types` resolves to `src/types` sources under `pnpm build --stub`, cascading TS6307 errors across ~236 files (presets/types/utils). Under stub, `tsc --noEmit` also redirects runtime imports to missing `.tsbuild` declaration outputs (`disableSourceOfProjectReferenceRedirect` is not honored by the TS 7 native preview). The boundary is instead enforced by the scoped `src/runtime/tsconfig.json` + `pnpm typecheck:runtime` and the `no-restricted-imports` oxlint override)
- [x] Add `import/no-restricted-paths` lint rules in `.oxlintrc.json` preventing `src/runtime/` from referencing `src/build/` or Node builtins. (implemented as `no-restricted-imports` override scoped to `src/runtime/**` with allowlist for Node-dependent runtime files: `_meta.ts`, `internal/context.ts`, `internal/cache-fs.ts`, `internal/polyfills/*`, `internal/error/_sourcemap.ts`)
- [x] Run `pnpm typecheck` to verify complete compile-time boundary integrity. (`pnpm typecheck` + `pnpm typecheck:runtime` + `pnpm lint` all pass)

### Phase 3: Domain Modularization & Monolithic File Cleanup (Medium Risk)
- [x] **Deconstruct `src/types/config.ts` (1,558 LOC):** Split into `src/types/config/` — `core.ts`, `features.ts`, `dev.ts`, `routing.ts`, `compiler.ts`, `advanced.ts` (section interfaces `Nitro*Options`), `shared.ts` (asset/compress/service/runtime-config types), `nitro-config.ts` (`NitroConfig`, `NitroConfigLayer`, `LoadConfigOptions`), re-exported via `index.ts` (`NitroOptions` extends all section interfaces — public API unchanged, verified via `dist/types/index.d.mts`).
- [x] **Centralize Environment Access:** `getEngineEnv()` in `src/config/env.ts` (config domain; `src/core/config/` does not exist) replaces `process.env` reads across build/compiler (`src/build/**`), dev server, preview, CLI create, presets (build-time files only — preset `runtime/` code and generated code strings untouched), and test runners (`test/tests.ts`, `test/_fixture.ts`, `vitest.config.ts`).
- [x] **Consolidate Export Shims:** `package/exports/*` moved to `src/exports/`, compiled to `dist/exports/` via a `transform` entry in `build.config.ts` (works in stub mode as symlinks); `package.json` exports repointed. `package/tsconfig.json` remains (published `./tsconfig` export, not a stub).
- [x] Run `node scripts/dist-diff.ts` to confirm 100% API and type compatibility. (diff vs `nitro@3.0.261211-rc` shows only expected additions `dist/exports/*`, type-declaration reordering from the config split, and known post-release drift; `nitro/h3` + `nitro/*/types` resolution verified)

### Phase 4: Build System & Chunking Stabilization (Medium Risk)
- [x] Replace fragile directory path regexes in `build.config.ts` (`test: /src[/\\](build...)/`) with module-ID and entry-based chunking rules. (module ids normalized to project-relative paths via `modulePath()`/`inSrc()`/`allModulesIn()`; code-splitting group `test`s are now functions; chunk names unchanged — verified via `pnpm build` + node preset suite)
- [x] Formalize external dependencies categorization between bundled dependencies and peer dependencies. (`selfExternals`, `dependencyExternals`, `optionalDeps`, `typeOnlyExternals`, `builderExternals`, `specialExternals` — same set and order as before)
- [x] Validate full matrix build: `pnpm build` across all builder targets (`rollup`, `rolldown`, `rspack`). (`pnpm build` clean — 3.67 MB; `test/presets/node.test.ts` 100 tests pass under `NITRO_BUILDER=rolldown|rollup|rspack`)

### Phase 5: CI/CD Pipeline Modernization (High DX Impact)
- [x] Update `.github/workflows/ci.yml` to run `tests-rollup`, `tests-rolldown`, and `tests-rspack` in parallel matrix jobs leveraging Phase 1 sandboxed fixtures. (rspack split out of `tests-rolldown` into its own `tests-rspack` job; fixture worker dirs now include `process.pid` so concurrent vitest processes cannot share clones)
- [x] Re-enable `windows-latest` CI runners with isolated temp directories. (`tests-rollup` re-enabled on windows; `tests-rspack` added on ubuntu+windows; bun/deno setup stays non-windows)
- [x] Add dedicated `typecheck:runtime` step to CI verifying runtime isolate boundaries on every pull request. (added to `tests-checks` parallel steps; also added `tests-rspack` to `publish-nitro-nightly` needs)
