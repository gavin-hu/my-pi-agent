# How a part is reflected

A design has no kinds. It has parts — one moving piece of the future state each — and every part answers the
same five questions: its medium, its owner and lifetime, how it fails, how it is repaired, and what proves
it. The medium is the only one that varies, and it is never declared up front. It is earned, by asking one
question per part after the part exists.

## One question, seven media

```text
would a competent builder misbuild this part from its row alone?
│
├── no  ──▶ the row is the design. no sketch — and the document says which part it meant
│
└── yes ──▶ what would be misread?
             ├── who calls whom, who owns state                ──▶ component graph
             ├── the order of the steps, and where a transaction sits ──▶ sequence
             ├── what a person sees on screen                   ──▶ frame
             ├── who may act, and with what limit               ──▶ action table
             ├── what a caller must pass                        ──▶ protocol delta
             ├── what survives a restart                        ──▶ record
             └── what a reader is being taught                  ──▶ page outline
```

## The media, and what each one owes

Declaring a medium is a promise that its checks are answered. The red team asks them once, at the end.

| Medium | Owed when | What it must show | The checks it triggers |
|---|---|---|---|
| component graph | who calls whom, or who owns state, could be misread | each node's home, each edge's direction | the allowed edges; each state's owner and lifetime |
| sequence | an operation crosses parts and their order decides correctness | the hops, the transaction boundary, the lock | each failure and what the caller sees; which clock it reads |
| frame | a person reads it and the layout carries the meaning | one frame per state, at the floor width | empty, error, the floor width, the light theme, roles not colours |
| action table | a person acts, or may not | each state → action → outcome | the control that gates it; what the audit keeps |
| protocol delta | a caller passes something | the `+` and `−` lines, the default | the always-on cost; the retry window; what an old caller sees |
| record | anything survives a restart | the shape, the owner, the lifetime | money and time (below); the migration, and what is not rewritten |
| page outline | the change is words | the page, its rows | which reader it is for; what it duplicates |

## Repaired how

A part that moves nothing needs no repair and says `—`. The obligation is owed the moment a part writes
money, or leaves an outside party holding state that only it can correct:

- **money** — the reversal, the suspense account, the reconciliation job that pairs it, and how often it runs;
- **an outside party** — the settlement or transaction reference, and what is done when the two sides disagree;
- **anything a human fixes by hand** — that means the design is unfinished: name the path, or name the tool.

## Money and time, in a record

- An amount is **minor units and a currency**, never a float. A correction is a **reversal**, never an update.
- **`effectiveAt` is not `recordedAt`**: what the books say happened, and when we learned it. Name which one
  every reader of the record reads.
- A migration that touches money is **reconciled by total**, not by row count, or it is not done.
- A retention window is a constraint, not a default: it is as long as the mandate says, and longer than any
  retry window a client might use.

## A law is a part too

An invariant a test enforces — an import rule, a fence over the markup, a budget — is a part, and it is drawn
as a `sequence` of the check plus a `record` of what it holds (the allowlist, the ceiling, the ids). It is not
a page outline and not a paragraph of intent: the check has hops, and the thing it holds has an owner and a
lifetime like anything else.

## No medium belongs to an architecture

Layered, ports and adapters, event-driven, batch, plugin, screen-first — each is a design way, and each is a
constraint the project already holds. A way is never a section and never a closed list: it enters the
document as a constraint, and it changes which media are owed, not which sections exist. Tie a media name to
one architecture and the taxonomy is back, one level down.
