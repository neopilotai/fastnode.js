# Refactoring Plan — Domain Ownership for `src/`

Status: completed (committed as e54d7f4).

## Goal

Give every `src/` module a clear domain owner while keeping public entry
points (`builder.ts`, `vite.ts`, `rsbuild.ts`, `cli/`) as thin facades, and
keeping `package.json` exports, `dist/` layout and runtime chunking stable.

## Proposed target layout

```
src/
├── core/            # Nitro instance orchestration (createNitro, modules, globals, tasks, deploy)
│   ├── nitro.ts         ← src/nitro.ts
│   ├── module.ts        ← src/module.ts
│   ├── global.ts        ← src/global.ts
│   ├── task.ts          ← src/task.ts
│   └── deploy.ts        ← src/deploy.ts
├── routing/         # Route matching + nitro routing sync
│   ├── router.ts        ← Router<T> class + compileToString (from src/routing.ts)
│   ├── nitro.ts         ← initNitroRouting, matchNitroRoute, dedupe (from src/routing.ts)
│   └── rules.ts         (optional: route-rules helpers, if they diverge)
├── scanner/         # Filesystem scanning
│   ├── handlers.ts      ← scanHandlers, scanMiddleware, scanServerRoutes (from src/scan.ts)
│   ├── plugins.ts       ← syncScannedPlugins, scanPlugins (from src/scan.ts)
│   ├── tasks.ts         ← syncScannedTasks, scanTasks (from src/scan.ts)
│   ├── modules.ts       ← scanModules (from src/scan.ts)
│   ├── sync.ts          ← scanAndSyncOptions (from src/scan.ts)
│   └── _shared.ts       ← glob patterns, scanDir/scanFiles helpers (from src/scan.ts)
├── preview/         # Preview server
│   └── preview.ts       ← src/preview.ts
├── build/           # UNCHANGED (7 builder dirs already: vite, rolldown, rollup, rspack, bun, rsbuild, unbundled)
├── config/          # UNCHANGED
├── cli/             # UNCHANGED
├── dev/             # UNCHANGED (already uses _*.ts for internals)
├── prerender/       # UNCHANGED
├── presets/         # UNCHANGED
├── runtime/         # UNCHANGED
├── types/           # UNCHANGED paths, update imports only
├── utils/           # UNCHANGED
├── shims/           # UNCHANGED (build-time aliases; distinct from root shims/oxc-parser)
├── builder.ts       # UNCHANGED — public facade
├── vite.ts          # UNCHANGED — public facade
└── rsbuild.ts       # UNCHANGED — public facade
```

Explicitly NOT proposed (deferred or rejected):

- `src/core/{hooks,lifecycle}.ts` — hooks are a `Hookable` instance in
  `nitro.ts` (118 LoC total); splitting is premature.
- `src/integrations/{vite,rsbuild}` — EVALUATED, rejected. They are already
  cohesive under `src/build/vite` and `src/build/rsbuild` (they *are* build
  plugins), `build.config.ts` chunk naming special-cases
  `build/vite/**` → `_build/vite.[name].mjs`, and a move would rewrite dozens
  of internal `../../` imports for no ownership gain.
- `.changeset/` — repo uses changelogen (`changelog.config.ts`), not
  changesets.
- Root `shims/` vs `src/shims/` — both stay; root holds the linked
  `oxc-parser` package, `src/shims/` holds build-time dependency aliases.

## Verified findings (Stage 1–2)

### Importers of root-level `src/*.ts` files

| File | Importers (outside itself) |
|---|---|
| `nitro.ts` | `builder.ts`, `prerender/prerender.ts`, `build/unbundled/serve.ts`, `presets/_nitro/preset.ts`, `types/{module,runtime/index,config,hooks,index,nitro}.ts` |
| `routing.ts` | `nitro.ts`, `build/vite/dev.ts` (`matchNitroRoute`), `types/nitro.ts` (`Router` type), `build/virtual/_all.ts` (re-export chain) |
| `scan.ts` | `nitro.ts`, `build/{rollup,rolldown,rspack,bun}/{prod,dev}.ts`, `build/unbundled/{prerender,serve,dev}.ts`, `build/vite/_scan-watch.ts` — all import `scanHandlers` only |
| `preview.ts` | `builder.ts`, `cli/commands/preview.ts`, `build/vite/preview.ts` |
| `module.ts`, `global.ts`, `task.ts`, `deploy.ts` | `nitro.ts`, `builder.ts`, `types/*`, `build/virtual/_all.ts` |

### Hardcoded `src/` paths that must be updated on moves

- `build.config.ts`:
  - `chunkFileNames` regexes: `src/build`, `src/cli`, `src/dev`,
    `src/runtime`, `src/presets`, `src/utils`, and the catch-all
    `_chunks/nitro.mjs`.
  - codeSplitting group `test: /src[/\\](build[/\\](plugins|virtual|\w+\.ts))/`
    — expects top-level `src/*.ts` build files to land in `_build/common`.
    Moving `nitro.ts`/`routing.ts`/`scan.ts`/`preview.ts` changes which
    chunk they join → **dist layout change**.
- `vitest.config.ts`: `include: ["src/**/*.ts", "!src/types/**/*.ts"]` —
  glob, unaffected by moves.
- `tsconfig.json`: path aliases — verify before moving (check `paths`).
- `src/types/*` imports root files with relative paths
  (`../nitro.ts`, `../routing.ts`, `../deploy.ts`, `../module.ts`, …) —
  must be rewritten to `../core/nitro.ts`, `../routing/router.ts`, etc.
- `src/build/virtual/_all.ts` imports `../../routing.ts`? No — it imports
  `./routing.ts` (virtual template), which generates code importing
  `nitro.routing.*`. Check `src/build/virtual/routing.ts` template for
  embedded paths to `src/routing.ts` before moving.

### Oversized / multi-concern files

- `src/types/config.ts` — 1,558 LoC (public types; leave alone).
- `src/routing.ts` — 410 LoC, two concerns: nitro route-table sync
  (`initNitroRouting`, `matchNitroRoute`, `dedupeRoutes`) and the generic
  `Router<T>` (rou3 wrapper + `compileToString` incl. the single-wildcard
  optimization). Natural split point.
- `src/scan.ts` — 266 LoC, four scan domains sharing `scanDir`/`scanFiles`
  helpers and `pluginScans`/`taskScans` WeakMaps. Splittable along
  function boundaries listed above.
- `src/build/vite/plugin.ts` — 750 LoC; `src/prerender/prerender.ts` —
  550 LoC. Candidates for future work, out of scope for this plan.

### Circular dependency check

No import cycles found among root files (`nitro → {config,module,scan,routing,
global}` is a DAG). `src/types/* → src/*.ts` are type-only imports; moving
targets keeps them type-only.

## Execution order (one commit per step)

Status: steps 1–6 DONE, committed as e54d7f4. Dist smoke-tested: builder/vite/rsbuild entries export correctly.

1. **`routing.ts` → `src/routing/`** — DONE. `router.ts` (Router class +
   compileToString) and `nitro.ts` (initNitroRouting, matchNitroRoute,
   dedupeRoutes). Importers updated incl. `types/nitro.ts` and 3 unit tests.
   No `build.config.ts` change needed — modules fall into the same
   `_chunks/nitro*.mjs` catch-all as before.
2. **`scan.ts` → `src/scanner/`** — DONE. `_shared.ts` (glob internals),
   `handlers.ts`, `plugins.ts`, `tasks.ts`, `modules.ts`, `sync.ts`
   (`scanAndSyncOptions`). 13 `src/build/` files + `nitro.ts` + 5 tests
   updated.
3. **`preview.ts` → `src/preview/preview.ts`** — DONE. 5 importers updated.
4. **`core/` move** — DONE. `nitro.ts`, `module.ts`, `global.ts`,
   `task.ts`, `deploy.ts` → `src/core/`. `src/` root now contains only
   `builder.ts`, `vite.ts`, `rsbuild.ts`. `types/config.ts`,
   `prerender/prerender.ts`, `build/unbundled/serve.ts`,
   `build/vite/plugin.ts`, `builder.ts` and 11 test files updated.
   Note: `src/types/*` never imported `src/nitro.ts` directly (only
   `../deploy.ts` and `../routing/router.ts` type imports) — smaller
   surface than estimated.
5. **Verify build output** — DONE. `pnpm build` succeeded, all `package.json`
   exports, `bin`, `types`, and generated `.d.mts` declarations verified.
6. **Docs** — DONE. Updated `AGENTS.md` "Repository Structure",
   `.agents/architecture.md`, and `.agents/vite-dev.md`.

## Verification per step

- `pnpm stub` after build-logic-adjacent moves.
- `pnpm typecheck` (catches stale relative imports).
- `pnpm test:rollup` minimum; full `pnpm test` before merge.
- `pnpm lint` / `pnpm fmt`.

## Risks

| Risk | Mitigation |
|---|---|
| `dist/` chunk layout shifts | Do moves + `build.config.ts` regex updates in same commit; diff dist |
| `types/*` type-only imports break | typecheck catches all |
| Virtual module templates embed source paths | grep `src/build/virtual/` for `../../` imports before each move |
| `Router` single-wildcard optimization regresses | it lives in `compileToString`; move verbatim, unit tests exist? add one if not |
| Public API drift | `builder.ts` is the only export surface for these; keep re-exports identical |
