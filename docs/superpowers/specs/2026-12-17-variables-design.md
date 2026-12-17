# Global Variables — Design

Status: approved by user (short design, small change).

## Intent
User wants to define variables (e.g. `{{token}}`) in a right-side panel. They are swapped into the request when it is sent. Goal: reuse values (tokens, base URLs, IDs) without retyping them in every request.

## Goals
- Global variable list, persisted in `store.json`.
- `{{name}}` substitution in URL, header keys/values, and body.
- Same substitution for Send and Copy-as-curl.

## Non-goals
Environments, per-project variables, secret masking, `{{` autocomplete. The store shape leaves room to add environments later.

## Anti-goals
- Resolved values (secrets) must never land in saved requests or history.
- Variable values must never be re-expanded (no loops).

## Approaches
1. **Substitute at send/copy time, keep stored request literal (chosen).** Secrets stay out of history; editing a variable updates all saved requests.
2. Replace values in the editors as the user types. Rejected: leaks secrets into saved requests and history, and saved requests go stale when a variable changes.

Scope alternatives (global / environments / per-project): user chose **global** for now.

## Design
- **Data:** `AppStore.variables: Variable[]`, where `Variable = {key, value, enabled}`. `readStore` defaults it to `[]` for old stores.
- **Panel:** collapsible right-hand panel, key/value/enabled rows in the style of `HeadersEditor`. Autosaves on change.
- **Substitution:** pure `applyVariables(request, vars)` in `src/shared/`.
  - Replaces `{{name}}` in URL, header keys and values, and body.
  - Disabled variables ignored.
  - Unknown names left untouched.
  - Single pass, no recursive expansion.
- **Call sites:** `send()` in `useStore.ts` and the copy-curl path in `RequestPanel.tsx` apply it before building.
- **Undefined variables:** warn before sending (list the missing names) but still send. Warn rather than block because a literal `{{...}}` can be valid in a body.
- **History:** stores the unresolved request; the displayed response is the real one.
- **Tests:** bun unit tests for `applyVariables`: disabled variables, undefined names, repeated names, non-recursion.

## Calls made by Claude (not explicitly agreed)
`{{name}}` syntax; URL included in substitution; warn-don't-block.

## Left to builder
Exact panel placement and styling within `App.tsx`; warning UI form (toast vs inline).
