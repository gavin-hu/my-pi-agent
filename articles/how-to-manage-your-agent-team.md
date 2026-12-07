# How to manage your agent team with my-pi-agent

You open a second agent session and the first one forgets everything you agreed. Then a third, and now
nobody knows who is editing what, or which of them approved the thing that just merged.

my-pi-agent is the Pi package that fixes this. One install gives every session on the machine three
shared surfaces: a board of cards, a seat that signs, and a bus for mail. This piece is the working
model, in the order you meet it.

By the end you can run four sessions on one repository, say who holds what, and know which of them is
allowed to say yes.

## What you are installing

    pi install npm:@gavin-hu/my-pi-agent

It is one Pi package: extensions, skills and themes, loaded from the manifest. Nothing is compiled and
no file is written into your checkout, so an upgrade is a package upgrade. Every extension is on by
default, and /bytefly is the control center — one row per extension with a checkbox, if you want to
turn one off.

Two of those extensions carry the whole of what follows:

- **board** — the cards, the seat, and the round. Model-facing tools: board and card. Words for you:
  /board, /lead, /team.
- **session-bus** — mail between sessions. Model-facing tool: session. Word for you: /sessions.

Two more do quiet work here. **plan** owns the plan file a card's contract names, and **worktree** gives
a card its own checkout. Both are on by default too.

The model reads the record through tools. You read it through those four words. That split is the whole
design, and it is why nothing below asks a model to remember anything.

## Six words first

Everything below uses these, and nothing else.

- **Board** — the shared list of work, one per repository. A record, not a chat.
- **Card** — one item of work on it. It has an id, a few facts, and an owner.
- **Lane** — a card's state: backlog, plan, execute, blocked, done. Computed from its facts, never set
  by hand.
- **Seat** — the role that says yes. One session holds it at a time, for ten minutes at a stretch.
- **Pen** — the signature itself. On the default board, the pen is your keystroke, not a model's.
- **Bus** — the mail channel between sessions. You put a session on it; it cannot put itself on.

If you keep only two of those, keep card and pen.

## The 60-second version

1. Work is cards on a board. You create them, sessions claim them.
2. A card is signed twice: a contract before the work, a spot-check after it.
3. One session holds the seat and spends the pen. It does not also do the work.
4. A card's paths are its permission — including which commands may run.
5. Mail arrives at the peer's next turn, never mid-turn.

Everything past this is the why and the sharp edges.

## 1. The board is the record, so the chat does not have to be

A card is one unit of work; the board is all of them. Creating one is the board tool's add:

    board add title "Billing webhook accepts orders"
    #1 backlog · Billing webhook accepts orders

Add is the only way onto the board. After that the board never names a card again — the card tool takes
an id for each of its sixteen verbs. That split is the first rule of the surface: a tool speaks about
the list, or about one item, and the presence of an id tells you which.

Five lanes hold cards, and the habit worth forming earliest: a lane is computed, never stored. A merge
closes a card. A park on an owned card blocks it. An approval opens execute. A card nobody holds sits
in the pool. You do not move a card into execute — you sign its contract and the lane follows.

So when a session and a person disagree about where a card is, the board is right and the conversation
was a guess. That is the whole reason to keep the record outside the chat.

The cards are files under ~/.pi/agent/repos/<repo-id>/board/, one per card, and every write compares
against what it read. Two sessions editing different cards never fight, and neither holds a lock.

The board also serves a page, but the page is a view. Nothing is claimed, moved or signed from a
browser — that matters when a teammate screenshots it into a chat.

## 2. Only one session signs, and it does not work

The seat is a role, taken with /lead take. It lives in a lease file and lapses ten minutes after its
holder stops renewing: long enough to approve something, short enough that a crashed session does not
hold the pen overnight. /lead says who has it. /lead drop gives it back. /lead hand passes it to a peer.

The rule that keeps this honest: the session that approves a contract must not be the one that works
it. A lead holding a card in execute is refused its next take, by name. So a lead runs little and lands
what others ran — and on the default board the signature is not even a tool call. It is /board sign
followed by an id, typed at a keyboard, because a keystroke is the one thing the host can read as a
person being present.

The seat's own brief is four lines, printed by the board tool's state. Read OWED and stop when it is
empty:

- **standing** — who holds the seat, and whether the term is still live.
- **OWED** — what only the seat can finish. A contract waiting for your pen.
- **DECIDE** — cards parked on a person. No session may lift those.
- **MORE** — peers, their unread mail, the pool.

## 3. Two signatures: the contract, then the spot-check

Every card is signed twice, and mixing them up is how a team stalls.

The first is the contract, agreed before any work: the plan file, the goal, the acceptance test, what
is out of scope, and a verify command. The plan file comes from the plan extension's plan mode, so the
design was reviewed before the contract named it. Verify is not optional, and a card with no contract
cannot present at all.

The second is the spot-check, agreed after the work. Presenting runs that verify command in the tree
you name, and then the pen signs the run.

Presenting asks. Signing answers. A holder presenting its own card is normal and expected. A holder
signing its own card is refused outright — it releases the card first — and that refusal is the design
working, not an obstacle to route around.

Two details bite. The tree you sign must be the tree that lands, so name it when you present — and give
the card a worktree, which is what the pack's worktree extension is for. And a signature covers only
what it was shown: editing a card's contract or its paths drops the presentation, so it costs a present
and a sign again.

One asymmetry worth knowing: the lane moves on its own. Once the approval lands the card is in execute,
with no advance call needed. Advance only carries the step the facts have not taken, and calling it
early is not an error — it is a sentence telling you where the card already is.

## 4. A card's paths are its permission, and that includes the shell

A card's paths are not a hint list. Once a card is in execute they bound writing, editing and running
commands. Hold a card in plan, or hold none, and try to run something:

    board: no card of yours is open; bash needs the card in execute.
    `card take <id>` then `card advance <id>` opens the work.
    Or `/team leave` to work without the round.

People read that gate as a file guard and are surprised when it stops a shell. It is a work gate: the
unit of permission is the card, and the lane decides. The escapes are /team leave — off the round, no
card, no gate — and naming the path in the card before you need it.

Keep three things apart, because each refuses something different:

- A bus claim is visibility. It refuses nothing.
- A card's paths are scope. They bound your own tools, not a peer's.
- The merge is enforcement. It cannot stop an edit; it proves the overlap after the fact.

## 5. Mail arrives at the next turn, never mid-turn

A message reaches a peer at that peer's next turn, so mail is never delivered inside the turn that is
waiting for it. To wait on a reply, arm the listener and end your turn.

    session send to billing-web text "the API route is free"
    session send to * kind event text "main moved to 8f2c1de"

Five verbs — status, send, read, withdraw, discard — and four kinds. Message is the default. Event is
the only kind a broadcast may carry. Ask is a question that does not block you and whose id travels
with it, so a reply can name it. Handoff owes the card it assigns.

Read marks mail told without consuming it, and pages with after and before when an inbox is long.
/sessions opens the live screen in the terminal: mail you are owed, who is on the bus, and what nobody
holds.

Membership is not a tool verb. /team join with a label is a person's door — and /team join <label>
--take displaces a live session wearing the same name, which a second pane on one machine really does
need. Sending refuses a session that has not been through that door. The asymmetry is deliberate: a
session may address its peers, but only a person decides that it is on the team.

## 6. A stopped owner does not free its paths

The most expensive mistake in a team of sessions: a card whose owner has stopped is not a card whose
paths are free.

Claims end ten minutes past the owner's heartbeat, and whichever session runs the prune leaves that
owner one notice naming what it lost. A card whose owner is gone is pooled by the next start's sweep —
but no record is not the same as stopped, and that case waits for a person. When you need a stranded
card back now, the seat releases it from anyone by name, and the round prints the verb so you do not
have to compose it.

## 7. Reading the team in one screen

The round is the ledger, and it has no headline on purpose. One row per member with name, holding and
state: quiet when someone has been idle a while, gone once their process stopped, not listening when
mail is waiting on a live peer, not on the bus when no record answers for an owner.

Then one line per queue, then the history as a single count, then one line per stopped owner naming the
cards and the verb that frees them. /team is the keystroke; the page's Team tab draws the same rows.

Scan it in that order: members, queues, stopped owners. A not listening row is a teammate who will not
see your message until it wakes. A gone row is paths you have to reclaim before you can work.

## Your first ten minutes

A working start, end to end. The comments say what each line buys you.

    /team join gavin                   put this session on the bus, listening
    board add title "Billing webhook accepts orders"
    card take 1                        the pool's card is yours, and in plan
    /worktree enter 1                  a checkout named for the card, so the sign is the tree
    plan enter                         read-only until you approve a plan
    card contract 1 ...                plan file, goal, acceptance, scope, verify
    card present 1                     asks for the contract's signature
    /board sign 1                      the pen, at your keyboard
                                       execute follows; the shell opens
    ... work, then commit on the branch
    card present 1 root <worktree>     runs verify in the tree that will land
    /board sign 1                      the spot-check
    card land 1                        the seat merges; the card closes itself

## When you see one of these, do this

- “no card of yours is open” — take a card and advance it, or leave the round.
- “names no paths, so every write is outside it” — give the card a path.
- “its contract is not approved yet” — a person has to sign: /board sign with the id.
- “has no spot-check recorded” — the lane already moved; present the run.
- “is presented by its holder or the seat” — only the holder presents its own card.
- “cannot enter plan” — a dependency is unfinished, or the lane has no room.

Every refusal writes nothing and hands the card back exactly as it was. Read the sentence: the sessions
that stall are the ones that treat a refusal as something to work around, and that workaround is how
two people end up signing each other's work.

## What it does not promise

The board will not stop a peer editing a file outside its card. The merge proves the overlap, and only
afterwards. It will not deliver mail mid-turn, it will not free a stopped owner's paths on your
schedule, and it will not tell you what to work on — the pool is a list, not a plan.

What it does promise is narrower and worth more. The record is the branch. Every card that reaches done
was signed by somebody who did not write it. And any session, including one that started five minutes
ago, can rebuild the state of the team from the board alone.

That last property is the one to test before you trust it: open a fresh session, ask it what the team
is doing, and see whether its answer is the board's. If it is, you have a team. If it is a list of
guesses, nothing above is in place yet.

If you try this and hit a refusal this piece does not cover, reply with the sentence — those are the
ones worth writing down.
