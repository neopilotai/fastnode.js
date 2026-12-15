# Nitro Playground

A minimal manual development app for Nitro. Use it to try things out locally —
it is **not** a test suite (that lives in `test/`) and not a consumer example
collection (that lives in `examples/`).

## Run

From the repository root:

```sh
pnpm dev          # vite dev server (default)
pnpm dev:build    # production build to playground/.output
pnpm dev:start    # run the production build
```

Or inside this directory: `pnpm dev`, `pnpm build`, `pnpm preview`.

## Layout

| Path | Purpose |
|---|---|
| `server.ts` | Custom **server entry** at the project root. Auto-detected as `serverEntry` and registered as the `/**` catch-all route — it only sees requests no scanned route matched (demo: `/server-entry`, 404 fallback). |
| `server/` | Filesystem-scanned server code (`serverDir` in `nitro.config.ts`). |
| `server/routes/` | File-based routes (`index.ts` → `/`, `hello.get.ts` → `GET /hello`). |
| `server/api/` | API routes under `/api` (`health.get.ts` → `GET /api/health`). |
| `server/middleware/` | Global middleware run for every request (`request-id.ts` sets `x-request-id`). |
| `server/plugins/` | Nitro plugins registered automatically (`example.ts` adds a response header). |
| `public/` | Static assets served as-is (`robots.txt`). |

## Try it

- `/` — index route
- `/hello` — `.get.ts` method-suffixed route
- `/api/health` — API route convention
- `/server-entry` — handled by the root `server.ts` catch-all
- `/robots.txt` — static file from `public/`

Response headers `x-request-id` (middleware) and `x-playground-plugin`
(plugin) show the scanned `server/` features are active.

## Extending

Add a file and refresh — no config changes needed:

- `server/routes/users/[id].get.ts` → `GET /users/:id`
- `server/tasks/example.ts` → scheduled task (see `test/fixture` for task options)

Keep additions small and representative of Nitro conventions. If a demo needs
real assertions or fixture infrastructure, it belongs in `test/fixture/`
instead.
