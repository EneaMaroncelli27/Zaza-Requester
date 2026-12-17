# Global Variables Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A right-side panel of global `{{name}}` variables whose values are swapped into URL, headers and body when a request is sent or copied as curl.

**Architecture:** A pure `applyVariables` function resolves a request just before it is executed or turned into curl. The stored/saved/history request always keeps the literal `{{name}}`. Variables live in `AppStore.variables` and persist through the existing `store:read` / `store:write` IPC.

**Tech Stack:** Electron + electron-vite, React 18, zustand, Tailwind, bun test. bun/bunx only, TypeScript only.

**Spec:** `docs/superpowers/specs/2026-12-17-variables-design.md`

## Global Constraints

- Syntax is `{{name}}`; whitespace inside braces is allowed (`{{ name }}`); names match `[\w.-]+`.
- Substitution covers URL, header keys, header values, body. Nothing else.
- Single pass, never re-expand a substituted value.
- Disabled variables are ignored. Unknown names are left as literal text.
- Stored requests (current editor state, saved requests, history) keep the literal `{{name}}`. Only what is executed / copied is resolved.
- Missing variables warn but never block sending.
- bun only (never npm/npx). TypeScript only.

## Review Focus

- Value containing `$&` or `$1` is inserted literally (not treated as a regex replacement pattern) — Task 1 test.
- Value containing `{{other}}` is not expanded again — Task 1 test.
- Undefined name only in a disabled header, or only in the body while `bodyType` is `'none'`, does not produce a warning (it is not sent) — Task 1 test.
- Duplicate variable keys: first enabled one wins; row with empty key is ignored — Task 1 test.
- Old `store.json` with no `variables` field loads as an empty list — Task 2 manual check.
- Editing a variable after a send does not alter the history entry — Task 2 manual check.
- Known gap, deliberately out of scope: requests run through the MCP server (`src/main/mcp/server.ts`) are not substituted. Say so in the final report.

---

### Task 1: `applyVariables` pure function

**Files:**
- Modify: `src/shared/types.ts` (add `Variable`, `AppStore.variables?`)
- Create: `src/shared/variables.ts`
- Test: `src/shared/variables.test.ts`
- Modify: `package.json` (`"test": "bun test src/main src/shared"`)

**Interfaces:**
- Produces: `interface Variable { key: string; value: string; enabled: boolean }` and `AppStore.variables?: Variable[]` in `src/shared/types.ts`.
- Produces: `applyVariables(req: RequestData, vars: Variable[]): { request: RequestData; missing: string[] }` in `src/shared/variables.ts`. `missing` is the de-duplicated list of referenced names with no enabled variable, in first-seen order. It only counts names in fields that are actually sent: the URL, enabled headers, and the body when `bodyType !== 'none'`. Disabled headers are returned untouched.

- [ ] **Step 1: Write the failing tests** in `src/shared/variables.test.ts` (bun:test), one test per line:
  - replaces in url, header key, header value and body: `url 'https://{{host}}/x'`, header `{{hk}}: Bearer {{token}}`, body `{"a":"{{token}}"}` with `host=api.test, hk=Authorization, token=abc` gives `https://api.test/x`, `Authorization: Bearer abc`, `{"a":"abc"}`, `missing` equals `[]`.
  - `{{ token }}` with inner spaces resolves.
  - repeated name is replaced everywhere.
  - disabled variable is not applied and its name is in `missing`; literal `{{token}}` stays.
  - unknown name stays literal and appears once in `missing` even if used twice.
  - value `'$&-$1'` is inserted literally: result equals `'$&-$1'`.
  - value `'{{b}}'` for `a` is not re-expanded (`{{a}}` becomes `'{{b}}'`) even when `b` is defined.
  - duplicate keys: first enabled wins; a variable with empty key is ignored.
  - undefined name only in a disabled header: header untouched, `missing` is `[]`.
  - undefined name only in body with `bodyType: 'none'`: `missing` is `[]`.
  - input request is not mutated (compare to a deep copy).

- [ ] **Step 2: Run** `bun test src/shared` — expect FAIL (module not found).

- [ ] **Step 3: Implement** `applyVariables` and the types above. Build a `Map` from enabled, non-empty-key variables (first wins). Use one `String.replace` with the regex `/\{\{\s*([\w.-]+)\s*\}\}/g` and a **function** replacer so `$` sequences in values stay literal. Collect missing names inside the same replacer. Update the `package.json` test script.

- [ ] **Step 4: Run** `bun test src/shared` — expect all PASS.

- [ ] **Step 5: Commit**
```bash
git add src/shared package.json docs/superpowers
git commit -m "feat(variables): add applyVariables substitution"
```

---

### Task 2: Store, persistence, and send/copy integration

**Files:**
- Modify: `src/main/store.ts` (`readStore` returns `variables: parsed.variables ?? []`; `DEFAULT_STORE` gets `variables: []`)
- Modify: `src/renderer/store/useStore.ts`
- Modify: `src/renderer/components/RequestPanel.tsx` (copy curl)

**Interfaces:**
- Consumes: `applyVariables`, `Variable` from Task 1 (`@shared/variables`, `@shared/types`).
- Produces in `useStore` state: `variables: Variable[]`, `missingVariables: string[]`; actions `setVariables(variables: Variable[]): void` (updates state and persists) and `dismissMissingVariables(): void`.

- [ ] **Step 1: Change `persist`** in `useStore.ts` to `persist(history, projects, variables)` writing `{ history, projects, variables }`. Update every existing call site (`send`, `saveToProject`, `createProject`, `deleteProject`, `deleteHistoryEntry`, `deleteSaved`) to pass `s.variables`. Add initial state `variables: []`, `missingVariables: []`, and load `stored.variables ?? []` in `initStore`.

- [ ] **Step 2: Implement `setVariables` and `dismissMissingVariables`** as described in Interfaces.

- [ ] **Step 3: Change `send`.** Resolve first: `const { request: resolved, missing } = applyVariables(currentRequest, get().variables)`. Set `missingVariables: missing` when loading starts (this also clears the old warning). Call `window.api.execute(resolved)`. The history `entry.request` stays `currentRequest` (literal). `responseRequest` and `responseUrl` use the resolved request and URL, because the Raw tab shows what was actually sent and the preview navigates to the real URL. The empty-URL guard still checks the unresolved `currentRequest.url`.

- [ ] **Step 4: Change copy-curl** in `RequestPanel.tsx` `handleCopyCurl`: `buildCurlCommand(applyVariables(request, variables).request)`, reading `variables` from the store.

- [ ] **Step 5: Verify** `bunx tsc --noEmit -p tsconfig.web.json` and `bunx tsc --noEmit -p tsconfig.node.json` report no new errors, and `bun test` passes.

- [ ] **Step 6: Manual check** (`bun run dev`; after Task 3 for the UI part): quit and relaunch with a `store.json` that has no `variables` key — app loads and the variables list is empty. After a send that used `{{token}}`, the history entry still shows `{{token}}`.

- [ ] **Step 7: Commit**
```bash
git add src/main/store.ts src/renderer
git commit -m "feat(variables): persist variables and resolve on send/copy"
```

---

### Task 3: Variables panel and missing-variable warning

**Files:**
- Create: `src/renderer/components/VariablesPanel.tsx`
- Modify: `src/renderer/App.tsx` (`BuilderView` layout)
- Modify: `src/renderer/components/RequestPanel.tsx` (warning banner)

**Interfaces:**
- Consumes: `variables`, `setVariables`, `missingVariables`, `dismissMissingVariables` from Task 2.
- Produces: default export `VariablesPanel` (no props).

- [ ] **Step 1: Create `VariablesPanel`**, modelled on `HeadersEditor.tsx` (checkbox / key / value / delete rows, "Add variable" button, empty-state text). Placeholder for key is `name` and a hint line shows `Use as {{name}}`. Every change calls `setVariables`.

- [ ] **Step 2: Place the panel** in `BuilderView` as a fixed-width (about `w-72`) right column after the request/response column, with a header-bar toggle button that collapses it to a thin strip. Collapsed state is local `useState`, default open. It does not need to be resizable.

- [ ] **Step 3: Add the warning banner** in `RequestPanel.tsx` directly under the URL bar. It is shown only when `missingVariables.length > 0`, reads `Undefined variables: {{a}}, {{b}} (sent as-is)`, and has a dismiss button that calls `dismissMissingVariables`. Use the existing amber/slate Tailwind tokens used elsewhere in the file.

- [ ] **Step 4: Verify** typecheck as in Task 2 Step 5. Run `bun run dev` and check: add `token=abc`, send to a request-echo URL with header `X-T: {{token}}`, response shows `abc`; copy curl contains `abc`; reference `{{nope}}` and the banner appears and the request still sends; collapse and expand the panel; restart the app and the variables are still there.

- [ ] **Step 5: Commit**
```bash
git add src/renderer
git commit -m "feat(variables): variables side panel and missing-variable warning"
```
