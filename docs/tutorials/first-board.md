# Your first board

The board is a shared list of features for one repository. This walkthrough takes
one feature from an idea to `done`, through the two signatures it needs on the
way.

You need Pi and this package installed — see [Install](../install.md).

Two kinds of line appear below. What you **type** is a command — `/board`, or
`/plan` while a change is designed. What you **say** is a sentence, and the model
turns it into a tool call: `board` is the list and carries no id, `card` is one of
its cards and takes one, and neither is a shell command.

## Open the board

```text
/board
```

The first session in a repository serves the page on `127.0.0.1`; every other
session opens the same page instead of a second one. The command prints the
address, so a machine with no default browser still has the way in, and `/board
status` prints it again. The page is a **view** — it reads the cards and cannot
change them, so the terminal and the browser cannot disagree.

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
an existing user must act on. `edit` links one card to another with `dependsOn`.

## Take it and design it

```text
Claim card 1 and design the change before writing anything.
```

The card is yours, in `plan` — and "yours" means this session's. Ownership is a
session id, so a session that ends leaves a card another session can take back once
its record says it stopped, or that the seat reclaims at once; a reclaim keeps a
spot-check the reclaimer did not sign. A claim also names the next step: design the
change in plan mode, save the plan, then record what the card promises.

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
  verify: "bun test test/webhook.test.ts && bun run check" })
```

The fourth line is not optional: a contract that names no command cannot be
approved, because the spot-check would then be a sentence nobody can repeat. It
ends in `bun run check` because the suite proves the rule and the check proves
the tree the merge carries — format, `tsc`, the size gates and the sweeps — and
the spot-check runs nothing else.

`path` is the file `plan` action `write` returned — not one retyped from another
repository's store. It must be in this repository's plan store, and it must still
be there when the card moves to `execute`: a plan deleted after it was recorded
refuses the move.

`plan` and `execute` hold a limited number of cards: three in `plan` and five in
`execute` by default. A `take` past either is refused and says how many are already
there; finish, block, or release one first.

## Pass the two gates

A card cannot enter `execute` until its contract is approved, and cannot finish
until the work is spot-checked. Both signatures are the person's at the keyboard, and the
seat presents each ask to them:

```text
/board sign 1
```

```text
board: #1 contract signed by you · told gavin
```

The clause after the sign names the owner the bus reached, or says it could not.
Then the work itself starts — the holder advances the card, and `advance` refuses
until the contract is approved, naming the one fact missing:

```text
card({ action: "advance", id: "1" })
```

A card that is not ready to execute can be blocked instead. `blocked` waits on a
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

When the work is done, the person — or the seat that presents it — looks at it once:

```text
/board sign 1
```

```text
board: #1 work signed by you
```

Then the holder advances it — `card({ action: "advance", id: "1" })` — and the
card is `done`; one the seat lands closes itself. A session never signs a card it
holds: it releases the card before signing. You can sign your own, because the
slash commands above write the person's signature, not the session's. Every sign
tells the owner over the session bus, so the person waiting knows the lane opened.

## Look at it from the page

`/board` stays live: a card a session claimed, moved, or noted shows up without a
reload. Filter the cards, fold `done` away, or open the **Team** tab to see who
is live, quiet, or gone — and which cards are waiting on a decision.

<img src="../../assets/screens/card-dialog.png" alt="The card dialog: the card's title with its type, owner, lane and age beside it, its reason line, its contract with goal, acceptance, scope out and verify under the approval note, the plan and path hints it is started from, and when it last changed" width="1280" height="799">

*One card opened: the contract it promises, the plan it is executed against, and
the notes that explain it.*

## Set finished work aside

```text
board({ action: "archive" })
```

`done` cards leave the board for an archive that keeps their notes and plan. It is
one way: nothing un-archives a card, so sweep when the history is ready to leave.
A finished card an open card still waits on stays where it is, and the call
says which.

## Where to go next

- [`board`](../extensions/board.md) — the list's four verbs, the lanes, and the limits.
- [`card`](../extensions/card.md) — one card's sixteen verbs, its contract, and its two gates.
- [`plan`](../extensions/plan.md) — the plan the contract points at.
- [`session-bus`](../extensions/session-bus.md) — the bus every sign travels on.
