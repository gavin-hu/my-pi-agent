# doctor — one read-only checkup of the session and this package

`doctor` answers the question the other skills do not: **is anything broken or degraded right now?**
It probes the session it is running in — its tool roster, its configuration, its recall, its board and
policy, its worktrees — and, in this package's own checkout, the landing state. The reply is one
report: a mark per check, the condition that made a check a finding, and the door that fixes it.
Nothing is written, fixed, or recorded.

## What you can do

| What you want | What to do |
|---|---|
| Find out why a tool, skill, or command is missing | `/skill:doctor a tool never loaded` |
| Read a refusal and know what to do next | paste the sentence: `/skill:doctor the page says this session has no port` |
| See whether a stuck card, claim, or seat needs a person | `/skill:doctor` |
| Check the session before a landing | `/skill:doctor repo` |
| Understand what a `?` row means | read the Report section below |
| Know what was checked, and what was not | the closing line of every report names both |

## Try it

```text
/skill:doctor
```

The reply opens with the scope and the versions the checks read, then one row per check — `✓` clear,
`✕` broken, `!` degraded, `?` unread — with the fixing action indented under any finding. Nothing on
disk changes.

## Reference

**Two halves.** The session half runs wherever this package is installed: host version against the minimum the skill states, the tool roster against every loaded package manifest and your switched-off entries, both `bytefly.json` files, the recall block, the board and the sessions, and the worktrees. A row is skipped — and named in the closing line — when the extension that owns it is not installed or is switched off; an unreadable manifest is `?`, never a skip. The repo half runs only in this package's own checkout — root `package.json` names `@gavin-hu/my-pi-agent` or its repository matches, and `CONTRIBUTING.md` is present: the branch, a card whose work already landed, and leftover worktrees. Its landing rules are this package's, not a project's.

**A check is a probe the session can run** — a tool call, a file read, or a fact it already holds.
Anything only a keyboard can type is an action, never a check: the report names the door and you
decide.

**The marks.** `✓` clear · `✕` breaks a surface now · `!` degrades one silently · `?` unread, with
the reason. `?` is never a pass, and the closing line counts it separately. A half's mark in the
header is the worst among its own rows — `✕` over `!` over `?` over `✓` — and a half the request
never reached is left out rather than shown `✓`. A row's label is its check's name, lowercased.

**The actions.** At most three per report, one per finding, each naming an existing door: restart Pi,
`/bytefly` to switch an extension on, `worktree prune`, `card release`, `pi update`. A fourth finding
is stated without an action and the report says why.

**Nothing on disk.** No file, no memory note, no card note. The report is the reply, and it goes with
the conversation.

**The neighbours.** `next` picks the work, `board-triage` sequences the cards, `refactor` moves
structure, `plan` approves a change. `doctor` only reports what is wrong.

## Limits

- It reads no other extension's health report: a symptom that needs those numbers is handed to
  that extension's page by name.
- It never runs the project's gate or its tests, and it never fixes anything: `bun run check` is
  named, and you run it.
- The repo half exists only in this package's checkout; for any other repository it is `next` plus
  that project's own gate.
- In a partial install the session half checks what is installed: a row whose owning extension is
  absent or switched off is skipped and named, not reported as broken.
- A finding it cannot probe reads `?` rather than guessing, so a checkup that could read nothing is
  not a clean bill.
- It is not a monitor: it says what is true when it runs, and nothing is kept between runs.

## Learn more

- [Troubleshooting](../troubleshooting.md) — start from the sentence the terminal printed.
- [`bytefly`](../extensions/bytefly.md) — the control center, the switches, and the update notice.
- [`board`](../extensions/team.md) — the cards, the seat, and the two signatures.
- [`worktree`](../extensions/git.md) — the isolation the repo half reads.
- [`next`](./next.md) — what to do next, once the report is clean.
