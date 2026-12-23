# Your first board

The board is a shared list of features for one repository. This walkthrough takes
one feature from an idea to `done`, through the two signatures it needs on the
way.

You need Pi and this package installed — see [Install](../install.md) — and a git repository to
run it in: the round refuses outside one.

Two kinds of line appear below. What you **type** is a command — `/board`, or
`/plan` while a change is designed. What you **say** is a sentence, and the model
turns it into a tool call: `board` is the list and carries no id, `card` is one of
its cards and takes one, and neither is a shell command.

## Join the team

```text
/team join gavin
```

A card's owner is the name this session joined under, and with the session bus
loaded — how the pack ships — the `card` and `team` tools are hidden until the
session joins the team; a solo board with no bus keeps `card` inside a git repository. A bare `/team join` draws the first free name from
`team.names`; the label is what a peer addresses and what a card prints as its
owner. `/team leave` ends it.

## Open the board

```text
/board open
```

The first session in a repository serves the page on `127.0.0.1`; every other
session opens the same page instead of a second one. The command prints the
address, so a machine with no default browser still has the way in, and running it
again prints the address again. A bare `/board` prints the same board as a screen
in the terminal — the read, not the page. The page is a **view** — it reads the
cards and cannot change them, so the terminal and the browser cannot disagree.

Two tabs: **Board**, the five lanes, and **Team**, the queue of decisions and the
people holding cards. Opening a card shows its contract, the plan it is executed
against, and its notes, newest first.

## Put a feature on it

```text
Put a feature on the board: the billing webhook accepts orders, under src/billing.
```

The model calls the tool's `add` action with those three facts, and the card comes
back as one line:

```text
#1 backlog · Billing webhook accepts orders
```

A new card lands in `backlog` — the pool nobody holds. `paths` are hints about
where the work lives; `priority` is `high`, `normal`, or `low`; `type` is
`feature`, `bug`, `refactor`, `docs`, `test`, or `chore`; `breaking` marks a change
an existing user must act on; `note` records the first line the card explains
itself with. After the card exists, `card edit` is how its own fields change, and
how it records a `dependsOn` link to another card.

## Take it and design it

```text
Claim card 1 and design the change before writing anything.
```

The card is yours, in `plan` — and "yours" means this session's. Ownership is a
session id, so a session that ends leaves a card another session can take back once
its record reads `quiet` or `gone`, and the seat takes one back from anyone; a
reclaim keeps a spot-check the reclaimer did not sign. A claim also names the next
step: design the change in plan mode, save the plan (`plan` action `write`), present
it for the plan's approval (`plan` action `present`, not `card present`), then record
what the card promises.

```text
/plan add the webhook endpoint and its signature check
```

Approving the plan seeds your todo list and leaves plan mode. Next, record what
the card promises — `goal`, `acceptance`, `scopeOut`, and the `verify` command its
acceptance is checked by — with the plan file itself:

```text
Record the contract for card 1 from the plan we just approved.
```

```text
card({ action: "contract", id: "1", path: "<the path plan returned>",
  goal: "A retried delivery is accepted once",
  acceptance: "A duplicate event id returns 200 and writes nothing",
  scopeOut: "No new event types",
  verify: "bun test extensions/webhook/webhook.test.ts && bun run check" })
```

The fourth line is not optional: a contract that names no command cannot be
approved, because the spot-check would then be a sentence nobody can repeat. It
ends in `bun run check` because the suite proves the rule and the check proves
the tree the merge carries — format, `tsc` and this branch's suites — and the
spot-check runs nothing else.

`path` is the file `plan` action `write` returned — not one retyped from another
repository's store. Its ledger must be `approved` by `plan` action `present` before
`contract` records it: an unsigned, closed or unreadable plan is refused, naming
`plan` action `present` with that file (not `card present`, which asks the
contract's signature). It must be in this repository's plan store, and it must still
be there when the card moves to `execute`: a plan deleted after it was recorded
refuses the move.

`plan` and `execute` hold a limited number of cards: three in `plan` and five in
`execute` by default. A `take` past the plan cap is refused, and so is the
signature that would open `execute` past its cap; each says how many are already
there, so finish, block, or release one first.

## Pass the two gates

A card cannot enter `execute` until its contract is approved, and cannot finish
until the work is spot-checked. Both signatures are the person's, and each answers
an ask a session presented first:

```text
card({ action: "present", id: "1" })
```

`present` records the ask — the plan proof, or the run it just made — and writes
nothing else to the card. In `plan` it presents the contract and the plan file
behind it; past `execute` it runs the contract's `verify` command in the tree that
will land — refusing an uncommitted tree, which it names by path — and presents
that run. Then the person signs:

```text
/board sign 1
```

```text
board: #1 "Billing webhook accepts orders" contract approved · gavin was told
```

The clause after the sign names the owner the bus reached — the label it joined
under — or says it could not. The signature is the crossing: the card is in
`execute` the moment it is approved, and the `paths` it names are what this session
may write until the work is released or landed. There is nothing to advance.

A card that is not ready to be worked can be blocked instead. `blocked` waits on a
person, and the card records the one line it waits on — a decision, a dependency,
or a contract that is not written yet:
`card({ action: "park", id: "1", why: "<the decision>" })`. Resuming it goes back
to `plan`, or straight to `execute` when it was already approved before it was
blocked.

A card nobody is ready to work on is a different thing: it stays in the pool, and
`card({ action: "park", id: "2", why: "waiting on the 2.0 release" })` sets it
aside with that one line. It is not offered to anybody and stops counting as
unassigned; `card({ action: "resume", id: "2" })`, or a claim, puts it back.

Notes are how the card explains itself while it is worked:

```text
Note on card 1 that the signature check covers the retry path, and that the fixture is in.
```

When the work is done and committed, the session presents the run — `root` names
the tree it belongs to — and the person looks at it once:

```text
card({ action: "present", id: "1", root: "<the worktree>" })
```

```text
/board sign 1
```

```text
board: #1 "Billing webhook accepts orders" spot-checked · `bun test extensions/webhook/webhook.test.ts && bun run check` passed in .pi/worktrees/webhook (worktree-webhook @ 3ccd9cd) · gavin was told · next: /board land 1
```

The line adds what ran, where, and that it passed, because that is the one fact a
person at a keyboard cannot read off the card; a spot-check ends with the move it
opened, `/board land 1`. A session signs with the `card` tool
only a card it does not hold — it releases it first — and only where
`team.pen.authority` is `lead`; the slash command above needs neither, because it
writes the person's signature. Every sign tells the owner over the session bus, so
the person waiting knows the lane opened.

## Land it, and the card closes

`done` is not a lane the holder moves into: a card is `done` once its work is
landed, so the seat runs

```text
card({ action: "land", id: "1" })
```

which merges the reviewed branch on `main` and closes the card in the same act.
`card({ action: "close", id: "1" })` is the close for a card whose merge the
branch already carries; it is refused for one that is not landed yet, and names
the merge it wants.

## Look at it from the page

The page stays live: a card a session claimed, moved, or noted shows up without a
reload. Filter the cards, fold `done` away, or open the **Team** tab to see who
is live, quiet, or gone — and which cards are waiting on a decision.

## Set finished work aside

```text
board({ action: "archive" })
```

`done` cards leave the board for an archive that keeps their notes and plan. It is
one way: nothing un-archives a card, so sweep when the history is ready to leave.
A finished card an open card still waits on stays where it is, and the call
says which.

## Where to go next

- [`board`](../extensions/team.md) — the list's four verbs, the lanes, and the limits.
- [`card`](../extensions/card.md) — one card's fifteen verbs, its contract, and its two gates.
- [`plan`](../extensions/plan.md) — the plan the contract points at.
- [`worktree`](../extensions/git.md) — the checkout the work is done in, and the tree the spot-check names.
- [`team`](../extensions/team.md) — the round every sign travels on.
