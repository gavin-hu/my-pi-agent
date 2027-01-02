# codebase — the code pack's repository page

This extension is the pack's one entry, with two `/code` pages and lifetimes: `/browse` owns a
workspace-scoped tree page on the repository's shared server (refreshed in place on session
replacement), and `/review` owns a session-scoped review page with its own mount, review seam and
lifetime. The two never share a holder, a prefix socket or a close path. The user contract lives in
the pack's [`README.md`](../../README.md); this file is the contributor contract for the area.

Base knows nothing of this pack. The pack reaches base only through `@gavin-hu/pi-bytefly/lib/…`
subpaths, contributes its policy rows, plan rule and route exemption to base over
`contribution.ts`, and names no other extension's modules
(`scripts/public-subpaths.test.ts` and `scripts/isolation.test.ts` gate that boundary).

## Modules

| Area | Responsibility |
|---|---|
| [`index.ts`](./index.ts) | The entry: one enable switch, the policy contribution, the deferred tool-search activation, and the two doors wired to separate page lifetimes. |
| [`doors/`](./doors/) | The two doors: `/browse` and `/review` commands, their `session_start`/`session_shutdown` work, and the review door's branch ledger and pending-source channel. |
| [`comment/`](./comment/) | One review's state: `types.ts` (shapes), `store.ts` (the page's mutable review and write token), `ledger.ts` (the branch handoff), `session.ts` (one session's page lifecycle), `report.ts` (the pending notice burst). |
| [`page.ts`](./page.ts), [`page/`](./page/) | One mounted page's envelope: `/code` request routing, stream registry, live cadence and view routing; `page/types.ts` is the leaf contract, `page/workspace.ts` is the shared tree registry entry, `page/holder.ts` owns the session review page, and `page/file.ts` draws a file body for both views. |
| [`transport/`](./transport/) | The routers: `router.ts` dispatches browse, review and events; `browse/` serves the tree, files, static fragments and live status; `review/` serves the diff routes, the current page and its link builders. |
| [`shell/`](./shell/) | The shared web shell: page frame, rail, tabs, keys sheet, and the two views' names and addresses (`views.ts`). |
| [`view/`](./view/) | Server-rendered pages and the composed browser clients (`view/browser/*.js` templates + `view/browse/` and `view/review/` fragments), composed through `browser-source.ts`'s `composeClient`. |
| [`tree/`](./tree/) | The working directory as data: listing, classification, paths, fuzzy index and entry limits. |
| [`diff/`](./diff/) | Git comparisons: scope vocabulary (`modes.ts`, `scope.ts`), parsing, rendering, snapshot and the git readers. |
| [`config.ts`](./config.ts), [`config/`](./config/) | The `codebase.browse` and `codebase.review` blocks of `bytefly.json`, with the legacy `file-browse`/`code-review` sections read key by key. |
| [`tools.ts`](./tools.ts), [`command.ts`](./command.ts), [`schema.ts`](./schema.ts), [`contribution.ts`](./contribution.ts) | The `code_review` tool and `/review` command registrations, the shared schema, and base's policy contribution. |

## Layering

[`layering.test.ts`](./layering.test.ts) holds the area's one-way law, mirroring base's
`lib/layering.test.ts`: every module has a rung, imports its own rung or a lower one, names no
directory by exclusion or residue, and no relative import leaves this area. The rungs follow the
flow: leaf values (`schema`, `ttl`, `config`, `diff/modes`, `diff/scope`) → readers (`tree`,
`diff`) → shared records (`comment`'s types/store/ledger/report, `shell/views`) → shell and page
surfaces → `view` → `transport` → `page.ts` → `page/holder.ts` → `comment/session.ts` → `tools.ts`
and `command.ts` → `doors/` → `index.ts`. Single files with their own rung match by longest prefix.
The gate's ledger is empty; an upward import fails the suite rather than gaining an entry.

## State

Two kinds of state, two homes:

- **The live page** — its review record (scope, comments, drafts, reviewed marks, token, `rev`) in
  `comment/store.ts` — is the browser's live state. It lives as long as the page is mounted and a
  non-release page end drops it. It is not recorded on the branch.
- **The handoff** — the comments a reviewer sent, the sends the pending drain still owes, and the
  settles a drain reported — is `comment/ledger.ts`'s `code-review` custom entry
  (`{ kind: "send", id, comments, at }` and `{ kind: "settle", ids }`). The review door owns the
  ledger; `session_start` and `session_tree` rebuild it from the branch, a page send appends
  one entry, a settle appends one only when it removed a send. The pending source and the
  `code_review` tool read the ledger, so `/resume`, `/tree` and a fork keep the model's copy.
  An open page's store can differ from the branch ledger until it reloads; the branch is
  authoritative (`AGENTS.md#invariants`).

## Clients and tests

Both views serve one client each, assembled at request time from a template under
`view/browser/` and typed fragments; `composeClient` refuses an unfilled or unknown slot and any
transpiler namespace read, and browser fixtures live in the package's `fixtures/`.

Tests sit beside their module as `<name>.test.ts`; session and door tests drive the seams
(`repo`, `open`, `launch`, `mount`, `mint`, `now`, `ledger`) rather than the host. The package's
user-facing contract stays in the pack [`README.md`](../../README.md) and is not copied here.
