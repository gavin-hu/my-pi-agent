# @gavin-hu/pi-bytefly-team

bytefly's team pack: the board, the round and the mail — one card at a time, with the lead's own
signature.

![The team board page: Backlog, Plan, Execute, Blocked and Done lanes with cards, and a waiting strip above](../../site/assets/screens/team-works-warm.webp)

## Install

Requires a working [Pi](https://pi.dev). Install one name, not several:

```bash
pi install npm:@gavin-hu/pi-bytefly-team   # this pack, and the base it depends on
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

It depends on `@gavin-hu/pi-bytefly`, so the install brings the shared library, `serve` and `git`.
`/team join [<label>]` enters team mode and activates the `card` and `team` tools, the board
commands and `/mails`; `/team leave` returns the session to solo. A single session can join alone
when it wants the board's workflow and evidence; solo work uses base's plan, todo, goal and
worktree loop.

## What it ships

`team` — one extension in three halves: the membership, the cards and the mail. Both tools and
their commands belong to team mode: `/team join` is the only entry and `/team leave` the only exit.

- **The round** — who is here, and the seat. `/team` lists the round, `/team <label>` reads one
  member, `/team join [<label>] [--take]` joins, `/team leave` leaves and `/team rename <label>`
  renames a joined session; `/lead` reports the seat, and `take`, `drop`, `steal` and `hand <peer>`
  move it. The `team` tool is the session's own doors to the round once joined: `claim`,
  `unclaim`, `standing` and `seat`. The
  seat is a licence, not a filter — it removes no tool, and only on a `team.pen.authority: lead`
  board does it hold the pen. Dispatch wakes an idle member for a ready card or a review ask,
  re-targets a lost target, and puts debt no member can take in the person's queue.
- **The board** — the cards, one at a time. Once joined, the `card` tool is the board and one card by its id:
  `list`, `add`, `sweep`, `show`, `edit`, `take`, `release`, `resume`, `park`, `note`, `contract`,
  `verify`, `present`, `approve`, `review`, `resign`, `close`, `hand`, `drop` and `land`. The
  person or the seat approves a contract in `plan` and spot-checks a presented run in `execute`;
  `card verify` runs the contract's check in the named tree and keeps that fresh evidence for the
  `present` or `review` that consumes it. An independent reviewer runs its own `card verify`,
  naming the tree with `root`, then `review`.
- **The pen at the keyboard** — `/board` prints the board in team mode, and `/board open`, `close`,
  `sign <id>`, `hold <id> --why <sentence>`, `lift <id> --why <sentence>` and `land <id>` are the
  words a person types. `/next` starts a fresh session once nothing of this session's is in
  `plan` or `execute`, refusing with the cards still holding the door.
- **The mail** — the `team` tool's `send`, `read`, `ack`, `discardMail` and `withdrawAsk` in team
  mode; `read` pages without changing mail state and `ack` marks the shown ids told (applying
  `clearOnRead`); `/mails` opens the bus board over sessions, unread mail, mail no record holds and
  path claims.
- **The page** — `/board open` serves the board at `/team` on the repository's workspace page:
  the Works view (lanes, the asks band, the progress gauge, one card's dialog) and the Mails view
  (threads, with a thread open beside them). It reads only — `GET` and `HEAD` — and answers only
  with its token. The workspace registry keeps the page descriptor, token and note; `/new`,
  `/reload`, `/resume` and `/fork` hand the old runtime off and the replacement session resumes
  the same port with its own code, without carrying the old session into the page. The snapshot
  is repository state, and each browser tab carries a `viewer` id resolved against the live
  roster per request and stream, so two sessions see their own title and an ended viewer falls
  back to the shared `Waiting` title. `/board close`, team withdrawal or quit stops it, and
  status/close read the pointer file so a page served by another process is reported too.
- **The `board-triage` skill** — turns a board's open cards into a prioritized wave plan and
  hands off to `card`.

![The mails desk: three threads on the left and one thread open on the right](../../site/assets/screens/team-mails-warm.webp)

## Configure

The `team` section of `bytefly.json`, the project's `.pi/` over the global one:

- `names` — the labels a join draws; `gavin`, `tom`, `jack`, `mike` and `sam` by default.
- `wip.plan`, `wip.execute`, `wip.perOwner` — the limits, 3, 5 and 1 by default.
- `pen.authority` — `person` (default), a human signs, or `lead`, the lead signs and lands.
- `contract.deps`, `contract.tests`, `contract.paths` — each `open`, `lead` or `closed` (default),
  recorded on the contract and shown on the card; never executed automatically.
- `land.mode` — `auto` (default), `remote` or `local`. The check command itself is base's neutral
  `project.check`, recorded by the `project` tool's `verify` action after one confirmation and
  inherited by a card's `verify` when its contract omits it.
- `lock.waitMs` — how long a board write waits for the write lock before refusing; 750 ms by
  default, clamped to 50..10000. Retries back off from 2 to 25 ms.
- `mail.ttlMinutes`, `mail.unheldGraceMinutes`, `mail.clearOnRead` — a day, an hour, and off.
- `worktree.required` — `true` requires a worktree for a card; false by default.

The pack contributes `team.wip.*`, `team.pen.authority` and `team.names` to `/bytefly` when it is
loaded, showing their Global and Project cells side by side. `pi config` lists extensions and switches one, and
`PI_DISABLED_EXTENSIONS=team` turns the pack off for a run.

## What it needs

- **A git repository.** Outside one every door refuses with the same sentence — `team requires a
  git repository: <path> is not inside one — run \`git init\` there, or open Pi in a git project.`
  — both tools stay out of the model's list, and no store or page opens. The first-write prompt
  or the agent's `project` tool (`action: git`, one confirmation) initializes a plain directory on
  `main` with a baseline commit. `plan`, `todo` and `goal` work without a repository too.
- **The base**, for the library, `serve` and `git`; `/board open` requires `serve`, and a disabled
  `serve` refuses before creating page state. A port is needed only for `/board open`.
- **A join for the board and the round.** Both `card` and `team`, `/board`, `/next` and `/mails`
  belong to team mode: `/team join <label>` activates them, and `/team leave` withdraws them. A
  single session can join alone for the board's workflow and evidence; solo mode uses base's plan,
  todo, goal and worktree loop. `/team rename <label>` works only while joined, and a second session
  on the same repository gets one hint to run `/team join`. Landing follows the repository's
  default branch (`main` or `master`).

## Learn more

- [bytefly](https://github.com/gavin-hu/my-pi-agent#readme) — the four packs side by side.
- [CHANGELOG](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md) — release history.
- [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md) — build, test,
  and release.
