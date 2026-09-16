# Frontend state refactor notes

Implemented T11, hook primitives in T12, state/provider side of T13, T16, archive caching in T17, and frontend conversation cap in T19.

- Replaced monolithic hooks.ts with compatibility exports and focused hooks for memory state, debounced persistence, settings, lifecycle, portraits, models, archive, ensemble, chat, and UI primitives.
- State updater functions are pure. Synchronous refs keep rapid edits and concurrent create/delete callbacks current. Writes serialize per agent and settings; queued changes survive slow requests. Failed deletion does not issue a PUT, 404 counts as deleted, and deletion waits for any already-started write before DELETE.
- Bootstrap results apply independently, including a successful empty list. Connection is null during bootstrap, then online/degraded/offline. UI agent implemented indicators through HealthContext.
- Pagehide and hidden visibility flush pending agent and settings PUTs with keepalive. A shared reservation budget holds outstanding body bytes across both hooks and repeated exit events; 60 KiB remains below browser quota. Pending entries are removed when dispatched, so cleanup does not duplicate an active unload save. Effect cleanup handles component unmount separately.
- The archive reads fresh data every time it opens or refreshes (the earlier 30-second TTL and 20-entry LRU were removed as unnecessary for a small local archive). Async ticket guards prevent an old list, selection or closed direct chat from applying a stale response.
- Ensemble transcript stores at most shared run.conversationMax (200) lines and a true truncation flag. UI agent wired the archive action. Direct chat passes AbortSignal and cancels on switch/close/unmount.
- Multiple contexts separate workspace, health/catalogue, ensemble, chat, archive, UI, and stable UI actions. Ensemble receives display identity only, so editing worldview, quote, traits, sliders or tools does not notify that context. Direct chat retains full agents to preserve its introductory quote. page.tsx only composes StudioProvider/StudioShell.
- Generic async/keyed async actions and modifier-enter submission hooks are shared primitives. Pure agent construction/selection and error formatting live in lib.

## Verification

26 tests in workspace.test.tsx, state-behavior.test.tsx, context-isolation.test.tsx pass. They cover StrictMode single PUT, empty/partial bootstrap, delete failure and 404, concurrent create/delete, write ordering and failed-old/new-success recovery, keepalive/unmount deduplication, settings exit save, quota guard, cache TTL/force/LRU/invalidation, stale selection/chat cancellation, bounded transcript, and React Profiler isolation. The actual ConnectedEnsemblePanel records zero commits after a persona-only edit. Owned files pass ESLint. Workspace TypeScript passes after coordinated UI nullable connection fix.

## Practical limits

Every agent/settings edit is also journaled in localStorage, namespaced by API deployment (agent drafts after a 150 ms debounce; flushes, cancellations and page exits journal immediately). Each agent draft records the fingerprint of the server version it was based on, and is only recovered while the server still holds that version; a draft overtaken by changes elsewhere is discarded. Safe schema validation guards recovery. On successful bootstrap, only draft IDs still present on the server are restored; absent IDs are purged. Acknowledgments clear only the identical draft payload, so an older response cannot erase a newer edit. Ambiguous delete failures suspend automatic persistence and retain the journal; the next bootstrap reconciles it before replay, avoiding resurrection. Edits and creates made during a delayed bootstrap are preserved.

Keepalive is best effort: a payload above available browser quota remains pending; an already-in-flight ordinary PUT cannot be converted into keepalive. Newer data for that same agent is not sent concurrently on pagehide because doing so could let the older request overwrite it. Component cleanup can still serialize the remainder while the page is alive. The journal recovers this newer data after the next successful bootstrap. If storage is disabled or its quota is exceeded, writes gracefully fall back to the in-memory queue and keepalive; draft crash recovery is then unavailable. Full guarantees across browser crashes and independent tabs still require server revision checks, outside the current unchanged API contract.

The profiler assertion verifies isolated ensemble commits in a DOM test; it is not a captured browser Profiler screenshot or a measurement of the total number of all page commits. Hook behavior changes are listed above; visual verification belongs to the UI/root validation work.
