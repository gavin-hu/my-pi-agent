# @gavin-hu/pi-bytefly-team

bytefly's team pack: the board, the round and the mail — one card at a time, with the lead's own
signature.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly-team
```

It depends on `@gavin-hu/pi-bytefly`, so the install brings the shared library, `serve`, and `git`.

## What it ships

- `team` — the round: who is here, what is on the board, and what it says to its peers. The `team`
  tool, `card` for one card by its id, `/team`, `/board`, `/lead`, `/mails`, and the window they
  share.
- `card` — one card's own verbs: take it, contract it, present it, move it, close it.
- `board-triage` skill — turns a board's open cards into a prioritized wave plan and hands off to
  `card`.

## What it needs

- **A git repository.** Outside one every door refuses with one sentence naming `git init`, both
  tools stay out of the model's list, and no store or page opens. `plan`, `todo` and `goal` still
  work there.
- **The base**, for the library and `serve`; a port is needed only for `/board open`.
- **A join.** On a loaded bus `card` and `team` stay hidden from the model until `/team join <name>`.
  `/bytefly` turns the extension off, and one switch covers the round — the cards, the mail and the
  seat go together.
