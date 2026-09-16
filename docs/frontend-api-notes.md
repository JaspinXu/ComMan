# Frontend API and test migration

`config/env.ts` centralizes the API base, documentation URL and public token.
vinext's installed implementation explicitly inlines `NEXT_PUBLIC_*` variables
into Vite defines; deployment values must therefore be set before building.
The original local host/port behavior remains the fallback.

`lib/api/http.ts` retains HTTP status in `ApiError`, validates response data, and
adds the public token. `ndjson.ts` owns byte-stream decoding and reader cleanup;
`studio-api.ts` owns endpoints, truncation limits and terminal-event validation.
`api.ts` remains the import compatibility barrel. `bootstrap` uses allSettled so
each resource can be applied independently. Production schema errors are logged
and fail only their request; returning malformed required shapes was rejected
because that would turn a recoverable transport error into a render crash.

The original five API assertions were migrated from Node test to Vitest. Message
and direct-chat fixtures now include real API agent identity fields required by
the schema; the original decoding, terminal, cancellation and history assertions
remain unchanged. Additional tests cover URLs/tokens, status-preserving errors,
partial/empty startup, malformed production data, schema drift and shared data.

The original SSR assertions remain in `tests/ssr`. Source-text UI assertions were
replaced by DOM/hook/API tests; see `ui-refactor-notes.md` for the mapping. Historical
removed-feature markers are checked separately by `scripts/check-forbidden.mjs`.
Type-level contract tests compare schemas with generated OpenAPI definitions.

Browser tests capture studio/archive in both themes and exercise editing/reloading,
creation, private chat, group runs, archive navigation and deletion. API responses
are deterministic browser-route fixtures; backend API tests separately use real
temporary SQLite storage and offline/mock providers. No verification spends live
model credits. Screenshot baselines were recorded before UI/CSS changes and are
not regenerated to accept refactor differences.
