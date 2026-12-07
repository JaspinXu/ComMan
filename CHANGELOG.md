# Changelog

## Unreleased — conversation quality (2026-12)

- Replies now stream as they are written: `delta` events on `POST /api/runs` and a new
  `POST /api/agents/{id}/chat/stream`. Deltas are not stored; archived runs keep whole
  `message` events, so existing records and clients still work.
- Characters really call their permitted tools (calculator, current time, and a new
  keyword search over past group replies) through function calling, up to three rounds
  per reply. Calls appear above the reply in the studio and the archive.
- Rewrote the group and one-to-one prompts: behaviour-level persona tendencies, length
  matched to the question, plain text only, and an explicit instruction to answer a named
  earlier point. Streamed text is cleaned of `<think>` blocks and "Name：" prefixes.
- Raised default reply budgets to 2048 tokens, and a reasoning model that still runs out
  now gets a clear error instead of an empty bubble. The example default model is now
  `qwen4:35b`, chosen by the eval in `docs/conversation-quality.md`.
- Studio: removed the left member list that duplicated the cast cards, and the cast
  folds to compact chips once a conversation starts; the shared scene opens by default;
  name, English name, initials, and colour are editable; a stop button for one-to-one
  chat; plain-language copy in place of storage and runtime jargon; the top-bar API link
  no longer causes a hydration mismatch.
- Added the `evals/` conversation-quality harness (fixed scenarios, deterministic checks,
  Claude rubric and blind pairwise judging).
- Removed the completed root planning documents (`REFACTOR_PLAN.md`, `TECH_DEBT.md`);
  they remain in history at `39f52a4`.

## Unreleased — technical-debt refactor

- Added API/stream/prompt snapshots, old-database tests, DOM/hook tests, browser
  workflows, original light/dark visual baselines, CI, strict backend type checks,
  frontend/backend dependency boundaries, and shared schema checks.
- Split backend domain/services/adapters/routers and frontend API/hooks/contexts/
  inspector/styles. Existing import entry points and default behavior remain supported.
- Centralized seeds, field/history limits and run enums; seed JSON now includes
  `portraitPrompt` in the pre-bootstrap frontend configuration preview.
- Added configurable API URLs, optional personal-deployment bearer token, CORS
  settings, request correlation, shared HTTP connections, run timeout, process-local
  rate limiting, optional retention, and optional run-detail event pagination.
- Added optimized static portraits and a bounded on-screen
  group transcript with an archive link. Remote generated images retain direct URLs.
- Updated compatible frontend dependencies to security fixes; vinext remains pinned
  exactly. Removed the unused OpenAI Python SDK and tracked personal editor settings.

### Behavior fixes

- [behavior-fix] `PUT /api/agents/{id}` keeps the stored `portraitUrl`/`portraitPrompt`;
  only the portrait endpoint changes them. A stale editor copy (debounced save, another
  tab, recovered draft) can no longer point an agent at a superseded, deleted image.
- [behavior-fix] Recovered drafts carry the server version they were based on and are
  discarded when that agent changed elsewhere, instead of silently overwriting it.
- [behavior-fix] A definitive (4xx) deletion rejection re-saves pending edits; network
  and 5xx failures stay ambiguous and never trigger an automatic upsert.
- [behavior-fix] Unhandled 500 responses now carry CORS headers, so browsers show the
  sanitized error and its request ID instead of a network failure.
- [behavior-fix] Upstream LLM/image failures log status and a truncated body server-side
  (still never returned to clients). Line-wrapped base64 image payloads are accepted.
- SQLite reads no longer wait on a process-wide lock; writes are serialized per database.
- The run archive reads fresh data on every open instead of a 30 s TTL / LRU cache.
- Compatibility modules (`backend.config`, `backend.seed`, `backend.prompts`,
  `backend.repository`, …) no longer emit import-time DeprecationWarnings.

- [behavior-fix] Malformed calculator syntax now returns 400; bounded AST, powers,
  operands and intermediate values reject expensive expressions before evaluation.
- [behavior-fix] Corrupt image responses, failed image downloads and file writes
  become sanitized 503 responses. Portrait cleanup failure no longer makes a
  successfully deleted agent look like a failed deletion.
- [behavior-fix] Unexpected provider/programming/storage failures no longer expose
  raw internal details. HTTP errors include a correlation ID; streaming errors finish
  with an error event instead of leaving a truncated success response.
- [behavior-fix] Portrait completion preserves concurrent persona edits and cannot
  recreate a character deleted during generation.
- [behavior-fix] Partial or empty bootstrap results preserve independently available
  health/settings; offline/degraded connections are visible. Unsafe response shapes
  fail the affected request instead of corrupting component state.
- [behavior-fix] State updates no longer schedule persistence inside React updaters.
  Saves serialize per entity, deletion waits for prior saves, and 404 deletion is
  treated as already complete. Failed deletion retains recoverable local edits.
- [behavior-fix] Pagehide/hidden visibility use keepalive with a shared quota budget.
  Durable drafts recover edits queued behind in-flight requests, and late bootstrap
  responses do not overwrite local edits. Stale archive requests cannot replace a
  refreshed cache; completed/cancelled runs invalidate the archive.
- [behavior-fix] Agent creation/update now use atomic database operations; concurrent deletion cannot be undone by an update, and duplicate creation cannot overwrite data. Cancellation during run creation waits for INSERT cleanup and marks the record cancelled. Portrait generation uses unique files and cleans failed or superseded files without deleting another generation.
