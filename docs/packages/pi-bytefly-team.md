# pi-bytefly-team — the round

One extension for the work several sessions share on one repository: the board of cards, the
mail between sessions, the claims a card takes, and the seat that signs. It was three
extensions — `board`, `session-bus` and `team` — and is one, because a join is the
precondition all three obey.

## What it ships

- [`team`](../extensions/team.md) — the round: who is here, what is on the board, and what it
  says to its peers. The `team` tool, `card` for one card by its id, `/team`, `/board`,
  `/lead`, `/mails`, and the window they share.
- [`card`](../extensions/card.md) — one card's own verbs: take it, contract it, present it,
  move it, close it.

And the skill the two drive: [`board-triage`](../skills/board-triage.md), which turns a board's
open cards into a prioritized wave plan and hands off to `card`. It reads these verbs, so it
ships with them rather than with the base.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly-team
```

It depends on the base, so the install brings the shared library, `serve`, and `git` — the
round admits a member's `git` and `worktree` calls, and `git` is the base's.

## What it needs

- **A git repository.** The round — `/team`, `card`, `/board`, `/lead`, `/mails` and the `team` tool — is a git repository's: outside one every door refuses with one sentence naming `git init`, both tools stay out of the model's list, and no store or page opens. `plan`, `todo` and `goal` still work there.
- **The base**, for the library and `serve`.
- **A port only for the window.** `/team` and `/mails` are the terminal's and need nothing;
  `/board open` serves the same round at `/team` on the session's port.
- **A join.** On a loaded bus `card` and `team` stay hidden from the model until
  `/team join <name>`, a name the project states or your own word at the keyboard; no `[BOARD]`
  line or board side effect runs before it, and a stale call refuses with the door. A solo board
  with no bus loaded keeps `card` inside a git repository. Nothing is a choice per session: `/bytefly` turns the extension
  off, and one switch covers the round — the cards, the mail and the seat go together. The cards
  are one file each under `~/.pi/agent/repos/<repo-id>/team/`.

## Learn more

- [Several sessions](../multi-session.md) — the shape the round makes, and what it does not promise.
- [Work a board](../tutorials/first-board.md) — one feature from `backlog` to `done`.
- [`team`](../extensions/team.md) — the lanes, the mail, the seat, and the store.
