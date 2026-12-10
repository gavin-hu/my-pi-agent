# Security

## Reporting a vulnerability

Only the newest tagged release is supported, so reproduce a report against that tag first.
Use GitHub's private security advisories (`Security` → `Report a vulnerability`) rather than
a public issue, and include the affected surface, the package version, your OS, the steps,
and the impact you believe it has. The boundaries below are what is in scope; a problem in
Pi itself or in a third-party dependency belongs upstream.

## What listens on your machine

One loopback server per session serves every page, and each page mounts a path on it
([`serve`](./extensions/serve.md) binds `127.0.0.1` once), so the unit of exposure is the
mount, not the socket.

- **`/codebase`** ([`codebase`](./extensions/codebase.md)) — one page, two drawings: the tree
  at its root, the diff under `review`. The tree half is read-only and rooted at the working
  directory; the diff half is tokenized, and every path answers one envelope — a request with no
  `Host`, or a foreign one, is refused before any route runs, on the tree's paths too.
  **`/files`** and **`/review`** still answer as `302` aliases to it, keeping the query (and so
  the diff's token), because a link in someone's scrollback should land.
- **`/board`** ([`board`](./extensions/board.md)) — a **read view**: `GET` and `HEAD` only,
  so a `POST` is refused before the token is read and no route reaches the board's files. The
  page mints one 128-bit token at start and compares it in constant time; the URL the browser
  opened at is the whole credential, with no cookie and no CORS. Writing a card is a tool's
  work, made as the session that called it, never as the page.
- **`/plan/<id>`** ([`plan`](./extensions/plan.md)) — tokenized, and its mount is given back
  on the owner's save or cancel, when the owner's page goes away, or at shutdown.

Every socket stays on `127.0.0.1`, the three pages answer from one shared policy (the same
CSP, `Host` allowlist, event-stream headers, and bind and close rules), and the two mutating
pages refuse a body a form could send. A remote turn — over WeChat, say — cannot reach them.

## What runs a process

- **[`worktree`](./extensions/git.md)** rebinds the session's working root and refuses a
  write, an edit, or an output redirection that resolves outside the checkout. It never
  discards a worktree that still holds work.
- **[`plan`](./extensions/plan.md)** classifies tools with a default-deny policy: unknown
  tools are denied, `powershell` is blocked outright, and every shell is refused. The `git` tool
  it keeps is admitted for its ten readers; its six writers are refused by the mode's own judge.
  The only permitted write is the plan file, created inside the plans directory and never through
  a symlink.
- **[`subagent`](./extensions/subagent.md)** launches a child `pi` process. Its `readOnly`
  mode grants the workspace readers and `read_doc` — no writing tool and nothing that leaves
  the machine. That narrows what a child may do; it is not a sandbox.

## What leaves the machine

- **[`web-access`](./extensions/web-access.md)** resolves a host before connecting and
  re-validates every redirect, refusing loopback, private, link-local, unique-local,
  multicast, and metadata addresses. `fetch.allowPrivateHosts` turns the guard off.
- **[`bytefly`](./extensions/bytefly.md)** asks Pi's package manager which configured
  packages are behind, so it runs the same npm and git checks Pi would, and makes one fixed
  `GET` of npm's `latest` document to name the version and the release URL. Neither path
  carries session data, and `PI_OFFLINE` turns both off.
- **[`wechat`](./extensions/wechat.md)** answers only the stored account's owner: the chat is
  that Pi session, with its tools. Anyone else is refused and counted, and `send_wechat` can
  message only the owner.

## What it reads and writes

`~/.pi/agent` (or wherever `PI_CODING_AGENT_DIR` points) is input a session **trusts**, and
most of it is read as instruction: `memory.md` is injected into every run, a bus message is a
message to act on, a card and its notes are work a session picks up, a plan under `plans/` is
reviewed and approved, an agent definition is a prompt a subagent runs, and `bytefly.json`
decides what is on and what it may do.

File modes separate **users, not processes**: every store is created `0700` with `0600`
files, which stops another account on this machine and nothing else. A process running as you
can rewrite any of them, and can read the page token and the WeChat credentials. So the
boundary is the OS account, not the pack: run it under an account you would trust with those
files, and treat a message, a card, or a note as unauthenticated however it arrived.

Text the model or a file wrote is neutralized before it reaches a widget, so a log line, a
filename, or a search result cannot move the cursor, repaint the screen, or hide what follows
it. What a screen may draw, and what a trusted line looks like, is the terminal kit's rule
set ([the design rules](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md#what-a-screen-must-do)).

## Learn more

- [Configuration](./configuration.md) — where a setting lives, and every key.
- [`bytefly`](./extensions/bytefly.md) — the control center, and the switches it writes.
- [Several sessions](./multi-session.md) — what the bus promises, and what it does not.
