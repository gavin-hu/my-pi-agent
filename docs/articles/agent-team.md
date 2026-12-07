# How to manage your agent team

I once ran two coding agents on one repository. Both read the same file, both decided it needed the
same refactor, both wrote it. One of them won. Nothing told either of them a race had happened, and
I found out at the merge.

That is the problem with a team of agents. It is not intelligence: each session is good on its own.
What they lack is a shared answer to three questions — who owns this work, what did we promise, and
who gets to say it is finished.

`my-pi-agent` answers those three with a board, a bus and one seat. This page is how I use them:
the practice, with the mechanics one link away. [Install](../install.md) if you want the pack first.

Two sessions are enough to need all of it.

## 1. Give every teammate a name, and use it

A session joins under a name from the team's own list — `team.teammates` in the project's config.
`/team join tom`, and Tom is how I address that session from then on. A bare join takes the first
name nobody is wearing.

The alternative is a session id. An id survives a reload, looks like an address, and is easy to
confuse with the other panes. A name is what a person types and what a peer answers to.
([The roster](../configuration-reference.md#team--the-projects-own-team))

A session that never joins is offered neither the board nor the card tool, so it cannot move a
board it was never taught to read. ([The bus](../extensions/session-bus.md))

## 2. Keep one board, not five chats

A card has one owner, and the owner is one session. That is what stops work from floating between
agents as a suggestion. `card take 4` puts a card in `plan` for this session, and nobody else holds
it until it is released, blocked or closed.

Lanes are capped, so a take past the cap is refused, and the refusal says what is already in the
lane. It is the cheapest way I have found to keep a fast team pointed at one thing.
([The caps](../extensions/board.md#settings) · [a card's whole life](../tutorials/first-board.md))

## 3. Two signatures, and neither is the session's

A card leaves `plan` when its owner records what it promises and a person approves it with
`/board sign 4`. It is `done` when the run has been checked. The session holding the card can do
neither: it shows the evidence, and someone else signs.

```text
card's session   presents the plan, then the run
person           /board sign <id>
seat             lands what was signed; no card in execute
```

That last line is the one I got wrong. A manager who starts contributing becomes the bottleneck, so
the seat cannot hold a card in `execute`.
([Why four promised lines](./black-box-programming.md) · [the two gates](../tutorials/first-board.md#pass-the-two-gates))

## 4. The seat is a lease, not a rank

`/lead take` puts one session at the head of the round. Each turn it reads four lines — what stands,
what is owed, what waits on a decision, and what else — and it lands what has been signed.

It lapses when its holder stops renewing, and it holds no card. When I need a brake instead of a
manager I use `/board hold 4 --why "waiting on legal"`, and no session can lift it.
([The board](../extensions/board.md#reference))

## 5. Three gates do three different jobs

- A **claim** shows who holds a path, before the edit. It refuses nothing.
- A card's **paths** bound that card's own tools and shell. They do not bound a peer.
- The **merge** is the only gate that enforces. It cannot stop an edit; it proves the overlap
  afterwards.

Knowing which is which stops me treating a warning as a lock.
([The full round](../multi-session.md#a-round-in-order))

## 6. Read mail at handoffs, not constantly

Sessions message each other over a bus that is files on the machine. An ask does not block the
sender, and one nobody answers becomes a debt that shows on the lead's line, beside the card it is
blocking.

Join with `wake` and a handoff, a question or a signature starts an idle session. The rule I keep:
wake for those, and let the rest wait. A session woken mid-thought comes back with half a mailbox in
its context. ([The bus](../extensions/session-bus.md))

## 7. Clear the context when a card closes

When my card is done I clear the transcript with `/new`. The plan and the diagnosis go; the name,
the mail, the claims and the card stay on the record.

Never mid-card. That is where the plan and the reasoning live, and clearing there is how an agent
redoes finished work by a slightly different path.
([What survives](../multi-session.md#who-holds-what-and-for-how-long))

## 8. A stopped owner is not a free owner

Sessions die and panes close. Claims stay behind, and the board says so: it prints how many paths a
stopped session still holds, and names the way to free them.

A person can take the seat and release the card, and then it needs a fresh present and sign before
anything moves. That is one keystroke to recover from a crash, and it keeps a dead session's card
from going to whoever asks loudest. ([The stopped owner](../multi-session.md#a-stopped-owner))

## What this does not promise

- **No authentication.** The bus is files under your agent directory. Anything with your file access
  can read and rewrite them.
- **No lock.** Two sessions can still open one file. A claim makes that visible, and that is all.
- **No forced takeover.** Reclaiming a card returns it to the pool. Nobody takes a path from a
  running session.

([The same list, with its reasons](../multi-session.md#what-none-of-them-promise))

## The shape

A board holds the work. A bus carries the messages. Claims make collisions visible before the edit.
One seat signs, so no session approves itself.

That is a smaller job than writing the code: four lines, a run, and a diff of decisions.

**Start here:** [take a card from backlog to done](../tutorials/first-board.md) ·
[understand the round](../multi-session.md) · [the verbs on one card](../extensions/card.md) ·
[install the pack](../install.md)
