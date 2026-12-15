# Plan: Playground structure + `lib/` → `package/` rename

> **Status: COMPLETE** — implemented in `70e974a5` (playground) and
> `6e7a5963` (`lib/` → `package/`). Verified: typecheck, lint, unit tests,
> `pnpm build`, `pnpm pack --dry-run`, and live playground smoke test
> (`/`, `/hello`, `/api/health`, `/server-entry`, `/robots.txt`, 404).

Goal: make `playground/` a useful, extensible manual dev app (without becoming a
second test suite), and give `lib/` a name that reflects its real role —
published package support files, not compiled library code.

Verified against the current tree (post-src-refactor). All file/line refs checked.

---

## Part 1 — `playground/`

### Current state (verified)

```
playground/
├── nitro.config.ts   # defineConfig({ serverDir: "./server" }) — dir does NOT exist yet
├── package.json      # nitro-playground, scripts: dev/build/preview (vite)
├── server.ts         # default export { fetch } → "Hello from Nitro playground!"
├── tsconfig.json
└── vite.config.ts    # nitro() vite plugin
```

Root `package.json` already wires it: `"dev": "pnpm -C playground dev"`,
`"dev:build"`, `"dev:start"`. `playground` is in `pnpm-workspace.yaml`.

**Key mechanics (verified in source):**

- `serverDir: "./server"` is already set in `nitro.config.ts` — creating
  `server/` activates filesystem scanning (`api/`, `routes/`, `middleware/`,
  `plugins/`, `tasks/` under it, per `src/scanner/`).
- Root `server.ts` is auto-detected as `serverEntry.handler`
  (`src/config/resolvers/paths.ts:93`) **and** registered as a route handler via
  `src/build/virtual/routing.ts:23-91` (`serverEntryImport`). Its default
  export's `fetch` acts as a catch-all-style handler; returning `undefined`
  falls through (renderer/404). Specific scanned routes win by route
  specificity, so `server/` routes and `server.ts` coexist correctly.
- `public/` at rootDir is the default public assets dir — no config needed.
- Verified live: `pnpm dev` in playground serves "Hello from Nitro playground!"
  (200) with the current setup.

### Target structure

```
playground/
├── README.md            # NEW — purpose, how to extend, boundaries vs test/ and examples/
├── package.json
├── nitro.config.ts      # unchanged (serverDir already "./server")
├── vite.config.ts       # unchanged
├── tsconfig.json        # unchanged
├── server.ts            # KEEP at root — custom server entry / catch-all demo
│
├── server/
│   ├── api/
│   │   └── health.get.ts        # GET /api/health → { ok: true }
│   ├── routes/
│   │   ├── index.ts              # GET / → simple HTML/text welcome
│   │   └── hello.get.ts          # GET /hello → greeting (shows .get.ts method suffix)
│   ├── middleware/
│   │   └── request-id.ts         # sets x-request-id header / event.context demo
│   └── plugins/
│       └── example.ts            # nitro plugin: addHook/log or runtime config demo
│
└── public/
    └── .gitkeep           # or a tiny favicon/text file to prove static serving
```

### What each file should demonstrate (keep small)

| File | Demonstrates |
|---|---|
| `server.ts` | Custom server entry; `fetch(req)` returning `Response \| undefined`; startup options shape (`NitroServerEntry`) |
| `server/api/health.get.ts` | `apiDir` + `apiBaseURL` convention, `.get.ts` method suffix |
| `server/routes/index.ts`, `hello.get.ts` | File-based routing under `serverDir` |
| `server/middleware/request-id.ts` | Global middleware (`/**`), `event.context` |
| `server/plugins/example.ts` | Plugin registration scanned from `serverDir` |
| `public/` | Static asset serving |

### Rules for the playground refactor

- **Do NOT copy `test/fixture`** and do NOT add assertions/tests. Playground is
  a manual smoke/dev environment; regression coverage lives in `test/`,
  consumer-facing examples in `examples/`.
- Keep `server.ts` returning a `Response` only for paths it should own (or
  return `undefined` to defer) so it doesn't shadow scanned routes — rou3 picks
  the most specific match, but a catch-all `server.ts` returning 200 for `/`
  would conflict with `server/routes/index.ts`. Decide precedence explicitly:
  recommended — let `server/routes/index.ts` own `/` and keep `server.ts` as a
  fallback returning `undefined` (or a comment explaining the mechanism).
- README should document: purpose, `pnpm dev` / `pnpm dev:build` /
  `pnpm dev:start` from repo root, the server.ts-vs-server/ distinction, and
  "add a file, refresh" workflow.

### Future growth (documented, NOT implemented now)

Only if multiple genuinely different dev integrations appear, split into
`playground/apps/{vite,rsbuild,minimal}` + root orchestration scripts and add
`playground/apps/*` to `pnpm-workspace.yaml`. Do not do this preemptively.

---

## Part 2 — `lib/` → `package/`

### Current state (verified)

```
lib/
├── assets.types.d.mts      # ambient `*?assets` module declarations
├── h3.d.mts / h3.mjs       # `nitro/h3` subpath (re-export of h3 + types)
├── rsbuild.types.{d.mts,mjs}
├── tsconfig.json           # shared compilerOptions, exported as `nitro/tsconfig`
├── vite.types.{d.mts,mjs}
```

### All references to `lib/` (verified by grep — complete list)

| Location | Reference | Action |
|---|---|---|
| `package.json:24` | `"files": [..., "lib", ...]` | → `"package"` |
| `package.json:42` | `"./h3": "./lib/h3.mjs"` | → `./package/exports/h3.mjs` |
| `package.json:48` | `"./rsbuild/types": "./lib/rsbuild.types.mjs"` | → `./package/exports/rsbuild.types.mjs` |
| `package.json:52` | `"./tsconfig": "./lib/tsconfig.json"` | → `./package/tsconfig.json` |
| `package.json:56` | `"./vite/types": "./lib/vite.types.mjs"` | → `./package/exports/vite.types.mjs` |
| `tsconfig.json:2` | `"extends": "./lib/tsconfig.json"` | → `./package/tsconfig.json` |
| `test/unit/build-env.test.ts:116` | expects alias `nitro/h3` → `lib/h3.mjs` | → `package/exports/h3.mjs` |
| `.agents/vite.md:252` | doc mentions `lib/assets.types.d.mts` | update path |
| `automd.config.ts:195` | `./lib/meta.mjs` inside a **commented-out** code block | stale example; update or leave (comment only) |

**No other references exist** — `src/`, `scripts/`, `docs/`, `examples/`,
`.github/` are clean. `libChunkFileName()` in `build.config.ts` is bundler
chunk naming, unrelated — do not touch.

### How the alias resolves (why this is safe)

`src/build/env.ts` `selfEnv()` (lines 133-142) builds bundler aliases for every
`nitro/*` subpath **from `package.json` `exports` at runtime** —
`nitro/h3` → `<pkgDir>/<export target>`. Updating the exports map automatically
updates all aliases; no source changes needed. Same for `nitro/vite/types`,
`nitro/rsbuild/types`, `nitro/tsconfig`.

### Migration map

| From | To |
|---|---|
| `lib/h3.mjs` | `package/exports/h3.mjs` |
| `lib/h3.d.mts` | `package/exports/h3.d.mts` |
| `lib/vite.types.mjs` | `package/exports/vite.types.mjs` |
| `lib/vite.types.d.mts` | `package/exports/vite.types.d.mts` |
| `lib/rsbuild.types.mjs` | `package/exports/rsbuild.types.mjs` |
| `lib/rsbuild.types.d.mts` | `package/exports/rsbuild.types.d.mts` |
| `lib/assets.types.d.mts` | `package/exports/assets.types.d.mts` |
| `lib/tsconfig.json` | `package/tsconfig.json` |

Keep all `exports/*` files together: `vite.types.d.mts` (and likely
`rsbuild.types.d.mts`) contain `/// <reference path="./assets.types.d.mts" />`
— relative refs stay valid because they move as a group. `tsconfig.json` stays
at `package/` root since it is package-level config, not a published subpath
wrapper.

### Risks

- **`files` list**: `"package"` must replace `"lib"` or the files won't ship.
  Verify with `pnpm pack --dry-run`.
- **Published consumers** importing `nitro/h3` etc. are unaffected — subpath
  names don't change, only internal targets.
- **`nitro/tsconfig` consumers** (`"extends": "nitro/tsconfig"` in user
  projects) unaffected — subpath unchanged.
- Name collision: `package/` vs `package.json` — legal, but slightly unusual.
  Acceptable per decision; alternative would be `pkg/` or `support/` — not
  recommended now.
- Root `tsconfig.json` `extends` is repo-internal only.

---

## Implementation order

| Stage | Change | Risk |
|---|---|---|
| 1 | Playground: add `server/` tree + `public/` + README; adjust `server.ts` precedence | Low |
| 2 | `git mv lib package`-style move into `package/exports/` + `package/tsconfig.json` | Medium |
| 3 | Update `package.json` (files + 4 exports), root `tsconfig.json` | Medium |
| 4 | Update `test/unit/build-env.test.ts`, `.agents/vite.md`, `automd.config.ts` comment | Low |
| 5 | Validate: fmt, lint, typecheck, unit tests, `pnpm pack --dry-run`, playground smoke | High impact |

### Validation

```
pnpm stub && pnpm build
pnpm fmt && pnpm lint && pnpm typecheck
pnpm vitest run test/unit          # covers build-env.test.ts
pnpm test:rollup                   # spot-check one builder suite
pnpm pack --dry-run                # confirm package/ files are included, lib/ gone
cd playground && pnpm dev          # manual: /, /hello, /api/health, static asset
```

Consumer subpath spot-check (from a temp dir or playground):
`import "nitro/h3"`, `nitro/vite/types`, `nitro/rsbuild/types`,
`nitro/tsconfig` resolve correctly.

### Commit strategy

Two commits matching the two independent changes:
1. `refactor(playground): add scanned server tree and README`
2. `refactor: rename lib/ to package/ for published support files`

---

## Out of scope

- No changes to `src/`, `dist/` layout, or public subpath names.
- No `playground/apps/*` workspace split (deferred until needed).
- `.changeset/` still not applicable (repo uses changelogen).
