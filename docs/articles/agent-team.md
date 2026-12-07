# How to manage your agent team

The first time I ran two coding agents on one repository, I learned the lesson in about forty
minutes. Both read the same file, both decided it needed the same refactor, both wrote it. One of
them won, and nothing told either of them that a race had happened — not a warning, not a conflict,
not one line of output. I found out at the merge.

That is the whole problem with a team of agents, and it is not an intelligence problem. Each
session is individually competent. What they lack is a shared answer to three questions: *who owns
this work, what did we promise, and who is allowed to say it is finished.*

`my-pi-agent` answers those three with a board, a bus, and one seat. What follows is the practice
rather than the reference: every mechanism is a link away, in the page that owns it.
[Install](../install.md) if you want the pack first.

Two sessions are enough to need all of it. The round is not a crowd.

## 1. Name every teammate, then address the name, not the id

A session joins under a teammate's name — `/team join tom` — drawn from the roster the project
states in `team.teammates`, and that name is the only address I use afterwards. A bare join takes
the first name nobody is wearing.

The id is the trap. Ownership is a session id, and an id is durable: it survives a reload, it looks
like an address, and it is exactly the thing I misremember when three panes look alike. A name is
what a peer answers to and what a person types, and it is a word you chose: the roster is
[the project's own team](../configuration-reference.md#team--the-projects-own-team).

The other half is protective. A session that has not joined is offered neither the board nor the
`card` tool, so it cannot move a board whose state nobody has taught it to read. Small, and it
decides which mistakes are possible. [The board](../extensions/board.md) owns the doors,
[the bus](../extensions/session-bus.md) owns the addresses.

## 2. One board, not five chats

A card has an owner, and the owner is one session. That single fact is what stops work from
floating between agents as a suggestion: `card take 4` claims the card into `plan` for this
session, and until it is released, blocked or closed, nobody else holds it.

The lanes are admission, and they are capped. A take past the cap is refused, and the refusal names
what is already in the lane — the cheapest focus mechanism I have found for a team that is faster
than I am. [The board's settings](../extensions/board.md#settings) hold the caps;
[your first board](../tutorials/first-board.md) walks one card through its whole life.

## 3. Two signatures, and neither belongs to the session doing the work

Separation is the point. Not review — separation.

A card leaves `plan` only when its owner has recorded what it promises and a person has approved
that promise with `/board sign 4`, and it is `done` only when the run has been spot-checked. The
session holding the card can write neither signature: it presents evidence, and the pen is
somewhere else.

What the four promised lines are, and why four instead of one, is
[the other article](./black-box-programming.md)'s subject. Here, what matters is who may not sign:

```text
session holding a card  ──▶  presents the plan          the contract gate
                            presents the run           the done gate
person at the keyboard  ──▶  /board sign <id>           the pen
seat, a licence         ──▶  lands what was signed      never a card in execute
```

That last line is the one I got backwards. A manager who starts contributing becomes the
bottleneck's best-intentioned contributor, and the fix is a rule rather than a discipline: the seat
cannot hold a card in `execute`. [The two gates](../tutorials/first-board.md#pass-the-two-gates)
are the same walkthrough's second half.

## 4. The seat is expensive on purpose

`/lead take` seats one session at the head of the round. It reads the board each turn in four
lines — what stands, what is owed, what is parked on a decision, what else — and it lands what has
been signed.

It is a lease, not a rank. It lapses when its holder stops renewing, and the chip says so — `lead ·
lapsed 2m`, not a bare `lead` — because an office nobody renewed is nobody's, however recently it
was held. It holds no card, and it is a licence rather than a lock: a lead runs the build it lands.

If a team needs a brake instead of a manager, that is a person's move — `/board hold 4 --why
"waiting on legal"` — and no session lifts it. Both are in
[the board's reference](../extensions/board.md#reference).

## 5. Three gates, three jobs, and only the last one enforces

This is the one I had to learn by confusing the three, so it is worth saying flatly.

- **A claim is visibility.** A card entering `execute` claims the paths it names, and a peer
  reaching for one is told who holds it before the edit. Nothing refuses the write it warns about.
- **A card's paths are scope.** They bound that card's own file tools and shell, so a session stops
  its own work at the edge it declared. They do not bound a peer.
- **The merge is enforcement**, and it is the only one. It cannot prevent an edit. It proves an
  overlap afterwards.

Holding the difference is what stops me asking a warning to be a lock. A claim will not save me
from two agents who ignored a warning; a merge will. The long version, one round in order, is
[several sessions](../multi-session.md#a-round-in-order).

## 6. Read the mail at coordination points, not constantly

Sessions talk over a bus that is files on your machine: a message to one peer, an ask that does not
block the sender, a handoff that owes a card. An ask nobody answers becomes a debt, and the lead's
turn block counts it — so the person who owes an answer sits on the same line as the card they are
blocking.

Waiting is a mode, not a loop. Join with `wake`, and a handoff, a question or a signature starts an
idle teammate's turn. Without it, mail waits until that session next runs.

The rule I keep: wake for handoffs, signatures and blockers; let everything else queue. A session
woken mid-thought is a session whose context is now half mail.
[The bus](../extensions/session-bus.md) has the shapes.

## 7. Clear the context at a card boundary, never mid-card

A card boundary is a context boundary. When my card closes I clear the transcript with `/new` — the
plan, the diagnosis and the open question all go — and the record carries the name, the mail, the
watch, the claims and the card across the reset.

Mid-card is the opposite case. The plan and the reasoning live only in the transcript, so clearing
there is how you get an agent that confidently redoes work it already finished, at a slightly
different path.

One caveat before it bites: membership belongs to the process, so `/new` and a reload keep the
record, while a resumed pane is off the bus until it joins again.
[Who holds what](../multi-session.md#who-holds-what-and-for-how-long) is the table.

## 8. A stopped owner is not a free owner

Sessions die. Panes close. What a crashed teammate leaves behind is path claims, and the surface
says so rather than implying a free slot: the board prints how many paths stay held by that
session, and names the doors that free them.

For the card itself the door is a person's: `/lead take`, then the seated session releases the card
back to the pool — after which a fresh present and sign are owed before anything else moves. It is
one extra keystroke to recover from a crash, and the keystroke that keeps a dead session's card
from going to whoever shouts loudest. [A stopped owner](../multi-session.md#a-stopped-owner) also
covers the paths a heartbeat takes back.

## What this does not promise

- **No authentication.** The bus is files under your agent directory, under your OS user. Any
  process with your file access can read and rewrite them.
- **No lock.** Ownership is a session id, so two sessions can still open one file. A claim makes the
  collision visible before the edit, and that is all it does.
- **No forced takeover.** Reclaiming a card returns it to the pool; nobody takes a path from a
  session that is still running.

[What none of them promise](../multi-session.md#what-none-of-them-promise) is the same list with
the reasons.

## The shape, in one line

A board holds the work, a bus carries the messages, claims make collisions visible before the edit,
and one seat signs so that no session approves itself.

That is a smaller job than writing the code — four lines, a run, and a diff of decisions — and it
is the only reason I can keep up with the sessions at all.

**Start here:** [take one card from backlog to done](../tutorials/first-board.md) ·
[understand the round](../multi-session.md) · [the verbs on one card](../extensions/card.md) ·
[install the pack](../install.md)
