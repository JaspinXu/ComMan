# Backend refactor implementation and verification

Implemented 2026-09-16, retaining the previous uncommitted T0.1/T7 golden fixtures and behavior assertions.

## Delivered scope

- **T1:** `core/config.py` owns environment loading and immutable settings. Added configurable CORS, default portrait, image settings, token budgets, optional run deadline, optional rate limit and retention. Invalid numeric values name their environment variable; nonpositive/nonfinite values, invalid provider URLs and invalid regexes fail at configuration time. Original database aliases, institution defaults, and default avatar remain compatible. Institution defaults with a key and regex CORS without a token warn at startup. `.env.example` documents the options.
- **T3:** Python seeds, tool manifests, field/history limits and enum data read the shared JSON files. Models are separated into domain modules with the same serialized schemas. The event Literal remains available to static checking and is asserted against the shared event list; shared run statuses are exposed by the domain module. Seed/API equality and complete tool-manifest equality are tested.
- **T4:** Authored domain errors map to the original detail envelopes. Unexpected HTTP failures return a generic 500 plus request ID; unexpected stream failures produce a sanitized terminal error line. Upstream bodies/transport details are not sent to clients. Malformed image responses, invalid base64, failed downloads and file writes become typed 503 errors. Deleting a database record succeeds even when old-image cleanup fails. JSON logging includes request correlation and server-side tracebacks.
- **T5:** SQLite is separated into connection, schema, migration, seed and three repository modules. Connections are reused per thread, use WAL/foreign keys/5000 ms busy timeout, and are explicitly closed in lifespan and tests. A process-wide reentrant lock serializes read/write contexts and close; writes use `BEGIN IMMEDIATE`. This deliberately favors correctness over concurrent reads for this local application. `user_version=1` migrates the old scene schema and caches legacy-column knowledge outside the create-run hot path. The compatibility facade retains the old methods and transactional `connect()`.
- **T6:** Run, chat and portrait database calls use `run_sync`/`asyncio.to_thread`. Cancellation cleanup is shielded. Cancellation during a pending create-run INSERT waits for that INSERT before marking the run cancelled, preventing orphaned running rows. An event-loop heartbeat regression proves slow repository reads do not block the loop.
- **T8:** Lifespan creates one reusable HTTP client, shares it across LLM/image adapters, and closes it on exit. Direct adapter construction retains a temporary-client fallback and supports injection. Local-demo trait extraction is shared with unchanged golden text. A configured run deadline supplies each successive provider call with the remaining budget, preserving the dependency on previous answers and avoiding an async-generator timeout scope that could cancel a consumer while suspended at a yield.
- **T9:** Real implementations now live in domain/ports/application/infrastructure/api. Routers resolve `get_runtime` through FastAPI dependencies, delegate use cases to services and read the provider capability flag instead of importing concrete providers. `backend.api` is a package because a same-name module and package cannot both provide a reliable compatibility path. Its `create_router(runtime)` still supports callers supplying a runtime, while the app factory uses dependency injection. Old Python module imports remain as compatibility exports.
- **T18:** Optional bearer auth covers mutating requests; preflight remains available. A process-local token bucket limits run/portrait POSTs when configured. Calculator checks expression length, AST count, numeric types, finite/intermediate values and power operands before evaluation. Arithmetic errors retain the existing public text where contract-tested.
- **T19:** Optional `after_sequence` and `limit` pagination is additive; omitting them returns all events. Optional startup/daily retention deletes old completed/failed/cancelled runs with cascading events and preserves active runs. Defaults remain off.
- **T20:** Removed unused `openai`, added separate development requirements and root Python tooling configuration. Ruff checks backend code, mypy strict checks domain/application, and import-linter enforces three actual forbidden dependency contracts. Compatibility removal remains a future version step as required by the plan.

## Additional concurrency fixes found during review

- Create uses an atomic insert-only repository operation, so concurrent duplicate creation has one winner and one conflict.
- Update uses an atomic update-only operation; a concurrent delete cannot be undone by an upsert. Legacy `save_agent` remains available for existing callers/tests.
- Portrait completion atomically merges only image fields into the latest agent. Concurrent persona edits survive, and deletion results in 404 rather than resurrection.
- Each portrait generation writes a unique filename. If persistence fails, only that request's generated file is removed on a best-effort basis; existing and concurrently generated files are not overwritten/deleted. Successful replacement atomically captures the previous URL and cleans that superseded file after commit, preventing normal regeneration from accumulating old files.

## Contract and validation evidence

The OpenAPI comparison established that only `/api/runs/{run_id}` adds the two query parameters. Component schemas and operation IDs are unchanged. The coordinator regenerated the snapshot after checking this difference. Original prompt and NDJSON golden files are unchanged; existing tests were adjusted only for owning-module patch paths, lifecycle cleanup, formatting and import organization.

Commands used from the workspace root:

```powershell
.venv/Scripts/python.exe -m unittest discover -s backend/tests -v
.venv/Scripts/python.exe -m ruff check backend
.venv/Scripts/python.exe -m mypy
.venv/Scripts/lint-imports.exe
```

The final suite includes regression coverage for safe arithmetic, internal error sanitization, deletion cleanup, image failure normalization, concurrent agent/event writes, pagination, optional auth/rate limits, shared seed/tool parity, event-loop responsiveness, run deadlines, retention cascade, client reuse and shutdown, portrait/edit/delete races, creation conflicts, cancelled INSERT cleanup, request correlation, configuration errors and the legacy router constructor.

Final recorded result: **54 backend tests passed** (the original 29 plus 25 regressions), Ruff passed, mypy strict passed across 15 domain/application files, and all 3 import-linter contracts were kept.

## Deliberate deviations and operational limits

- A timeout on a worker thread cannot stop Python CPU work. The requested calculator thread-timeout design was therefore not presented as protection: arithmetic is bounded **before** expensive operations, and the synchronous API handler already runs in FastAPI's worker pool. A future arbitrary-code tool needs process isolation, not a timed-out thread.
- Default CORS regex is deliberately preserved per the compatibility plan; production configuration should set explicit origins and disable the regex with an empty value. Auth, rate limiting, retention and group deadlines remain opt-in.
- The run deadline limits the cumulative generation budget. SQLite completion/cleanup can still take its configured busy timeout, and a provider that suppresses cancellation cannot be forcibly terminated by asyncio.
- Rate limiting is per process and global to costly endpoints, not distributed or per-user. Retention starts at process boot and repeats daily while the process is alive.
- Failure/delete/replacement cleanup is best effort and logs filesystem errors; files orphaned by process crashes or older application versions are not scanned by a background garbage collector.
- Live provider credentials, external deployments and real image-provider capability behavior were not exercised. HTTP behavior was verified with injected mock transports and the existing offline goldens.
