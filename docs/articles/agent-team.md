# How to manage your agent team

I once ran two coding agents on one repository. Both read the same file, both decided it needed the
same refactor, both wrote it. One of them won, and I found out at the merge.

That is the problem with a team of agents. It is not intelligence: each session is good on its own.
What they lack is a shared answer to three questions — who owns this work, what did we promise, and
who may say it is finished.

`my-pi-agent` answers those three with a board, a bus and one seat. Two sessions are enough to need
all of it.

<img src="../../assets/cards/agent-team-hero.png" alt="A poster headed A board, a bus, one pen: three columns — the board, with a card's id, its title, its paths and its owner; the bus, with three teammates and what each holds; the seat, with the four counts a lead acts on — over a strip reading two signatures, one pen, no lock." width="1200" height="628">

## The four moves

```text
  idea ──▶ backlog ──card take──▶ plan ──/board sign──▶ execute ──card land──▶ done
            pool       owned      contract approved     paths claimed       merged

  board   who owns what, what it promises, and what comes next
  bus     who is here, what each one holds, what waits in an inbox
  seat    one session that signs and lands, and works no card
```

Every section below is one moving part of that line.

## 1. Names, not ids

```text
  id     f3a9c1     survives a reload, means nothing to me
  name   tom        from team.teammates, and what I type
```

A session joins under a name from the team's own list: `/team join tom`. From then on I address Tom,
never the id. A session that has not joined is offered neither the board nor the card tool, so it
cannot move a board it was never taught to read.

## 2. One board, one owner

```text
  backlog   nobody holds it
  plan      one owner; the lane is capped
  execute   one owner; its paths are claimed
  blocked   parked on a person, with the one line it waits on
  done      merged, and out of the way
```

A card has exactly one owner, and that is what stops work from drifting between agents as a
suggestion. `card take 4` moves a card to `plan` for this session. A take past the cap is refused,
and the refusal says what is already in the lane.

## 3. Two signatures

```text
  card's session ──▶ presents the plan        never signs it
                 ──▶ presents the run         never signs it
  person         ──▶ /board sign 4            the pen
  seat           ──▶ lands what was signed    no card in execute
```

A card leaves `plan` when its owner records what it promises and a person approves it. It is `done`
when the run has been checked. The separation is the rule: the session that does the work cannot
approve it, and the seat that approves cannot do the work.

## 4. One seat, on a lease

```text
  /lead take     one session at the head of the round
  each turn      standing · owed · decide · more
  lapses         when its holder stops renewing
  brake          /board hold 4 --why "waiting on legal"
```

The seat reads the board in four lines and lands what has been signed. It holds no card, and no
session can lift a hold. A manager who starts contributing becomes the bottleneck, so this is a rule
rather than a matter of discipline.

<img src="../../assets/screens/team.png" alt="The Team tab as three columns: AGENTS with the lead pinned first and one card per session, NEEDS YOU as the moves only the seat can finish over the board's swimlanes, and ACTIVITY with the debts waiting and a recent rail." width="1280" height="1114">

## 5. Three gates, three jobs

```text
  claim   visibility    who holds a path      refuses nothing
  paths   scope         this card's tools     does not bound a peer
  merge   enforcement   the only refusal      proves the overlap afterwards
```

Only the merge enforces. A claim tells me who is in the file before I edit it. The card's paths keep
my own session inside its lane. The merge is where a collision is finally refused, and the only
place it can be.

## 6. Mail that waits

```text
  wake    a handoff, a question or a signature starts an idle session
  queue   everything else waits until its session next runs
  debt    an ask nobody answers, on the lead's line
```

Join with `wake` and the three things that matter arrive on their own. Let the rest queue: a session
woken mid-thought comes back with half a mailbox in its context.

## 7. Context at the card boundary

```text
  card closes   /new    plan and diagnosis go; name, mail, claims and card stay
  mid-card      never   that is where the reasoning lives
```

Clearing mid-card is how an agent redoes finished work by a slightly different path.

## 8. A stopped owner

```text
  session dies ──▶ its claims stay ──▶ the board says how many
  a person     ──▶ /lead take ──▶ release the card ──▶ fresh present, fresh sign
```

Sessions die and panes close. The board never implies a free slot: it prints what is still held and
names the way to free it. Recovering from a crash costs one keystroke, and it keeps a dead session's
card from going to whoever asks loudest.

## What it does not promise

- **No authentication.** The bus is files under your agent directory.
- **No lock.** Two sessions can still open one file; a claim only makes that visible.
- **No forced takeover.** Reclaiming a card returns it to the pool, and no path is taken from a
  running session.

## The shape

A board holds the work. A bus carries the messages. Claims make collisions visible before the edit.
One seat signs, so no session approves itself.

That is a smaller job than writing the code: four lines, a run, and a diff of decisions.

```text
  pi install npm:@gavin-hu/my-pi-agent
```
