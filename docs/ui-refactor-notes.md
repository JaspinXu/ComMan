# UI refactor verification notes

## Behavior replacement mapping (T0.2)

The removed source-regex test mixed implementation names with user behavior. UI coverage now exercises rendered components through roles, accessible labels, visible text, forms, and click/keyboard events. No UI test asserts CSS class names or source file text.

| Former source assertion group | Executable replacement |
| --- | --- |
| ComMan/v1, JSON.stringify, customAttributes | `studio-components.test.tsx`: opening the JSON tab exposes the actual serialized schema and attributes |
| changeView, onViewChange(runs), ARCHIVE / SQLITE | navigation test clicks the run tab and verifies the archive empty state/provenance |
| listRuns/getRun-visible behavior | archive test renders stored scene, question and transcript; selects run, refreshes and filters |
| askEnsemble, storyBackground, conversation | ensemble test renders scene, prompt, transcript and submits with modifier Enter |
| updateGroupName, group-name-input, aria-label | group name test edits the accessible textbox and verifies emitted value |
| createAgent, 添加新人物 | cast creation affordance and accessible creation-dialog fields; hook suite covers persistence/default portrait |
| generatePortrait, 新人物暂用默认形象, no automatic generation | identity test checks manual generation text/disabled service; state suite owns generation API/default behavior |
| customAttributes, 自定义特征, 性格, no 代表性表达 | identity test edits and submits custom fields and verifies wording |
| deleteSelectedAgent, 删除人物 | deletion button callback plus busy confirm dialog behavior; state/API suites own DELETE |
| sendChat, 1v1 对话 | cast chat callback, accessible chat dialog and disabled empty send; state/API suites own send |
| no export UI, old persistence claims, scene-library UI or composition-studio headline | negative rendered text assertions |
| old structural class names | replaced by semantic DOM and Playwright visual coverage; class names are intentionally not contractual |
| health/agents/settings/runs/portrait/chat paths, methods, reader parsing | owned by API/runtime and NDJSON tests, not component tests |
| layout title, package/dependency assertions | SSR and root-owned tooling verification |

`primitives-components.test.tsx` adds focus restoration, backdrop behavior, modifier-Enter handling, and image optimization selection. Existing `studio-components.test.tsx` tests also cover Escape, shared field limits and partial/offline bootstrap warnings.

## Scope and preservation

- `Dialog` owns the shared accessibility/ref behavior. Chat explicitly keeps `dismissOnBackdrop={false}`; creation and confirmation retain backdrop dismissal.
- `SubmitTextarea` is used by chat and the group prompt. Scene background remains a plain textarea.
- Inspector identity/mind/tools/JSON tabs own their local state and named form handlers. Clipboard timeout is disposed on unmount.
- Context connectors sit next to presentational components. Memoized rail, cast, archive and chat bubbles provide reconciliation boundaries. The ensemble connector consumes identity-only ensemble data and the stable health/actions contexts.
- Global CSS is 141 lines: tokens, reset, shell layout, root breakpoint values and reduced-motion preferences. Nine feature/shared CSS modules use a generated local `.scope` and `:where()` to retain original specificity; legacy descendant class names remain under that scope as explicitly permitted by T15. Responsive rules follow the owning feature. Theme selectors only override root tokens, including light/dark glyph display tokens.
- Static `/agent-images/*` portraits use the optimizer with actual rendered sizes (cast 176px, chat 48px, responsive inspector). Generated remote portraits remain unoptimized. Worker binding/fallback is verified by the root task.
- Successful/initial renders retain previous wording/layout. Offline/degraded bootstrap now shows the requested warning; truncated conversation exposes the requested archive link.

## Verification

The root captured four production screenshots before the CSS changes (light/dark studio/archive). After CSS migration, all four passed against those original baselines at the requested 0.1% threshold. No baselines were regenerated for this refactor. Root task owns complete browser flows and final production verification.

DOM tests were authored before the component migration; the initial test run was blocked by the old Cloudflare Vite configuration. Once the standalone Vitest configuration was installed, the suite passed and was expanded. See the final task report for the final test count.

## T13 measured render isolation

`context-projections-components.test.tsx` exercises the real inspector textarea while profiling the actual presentation views. Each presentation is instrumented with React Profiler in the test, retaining existing memo boundaries; the six feature regions are TopBar, rail, cast, inspector, ensemble, and dialogs.

| Action | Presentation regions committed |
| --- | --- |
| First persona keystroke (idle -> saving) | Inspector, TopBar (2) |
| Second persona keystroke while already saving | Inspector (1) |
| Debounced save completes (saving -> saved) | Inspector, TopBar (2) |

The assertions require these exact sets and the first edit's <=3 region count. Rail, cast, ensemble, and inactive dialogs remain unchanged. Status and display metadata have independent stable provider projections; rail/cast use the memoized display identity list, and inactive dialogs never subscribe to the full workspace. Context connectors now live in `components/studio-connections.tsx`, separating data subscriptions from the presentation views measured by the test. This automated Profiler evidence replaces a manually captured screenshot of developer tooling.
