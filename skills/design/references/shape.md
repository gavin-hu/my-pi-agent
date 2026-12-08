# How a part is reflected

A design has no kinds. It has parts — one moving piece of the future state each — and every part answers the
same five questions: its medium, its owner and lifetime, how it fails, how it is repaired, and what proves
it. The medium is the only one that varies, and it is never declared up front. It is earned, by asking one
question per part after the part exists.

## One question, six media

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
             └── what survives a restart                        ──▶ record
```

## The media, and what each one owes

Declaring a medium is a promise that its checks are answered. The red team asks them once, at the end.

| Medium | Owed when | What it must show | The checks it triggers | Drawn as |
|---|---|---|---|---|
| component graph | who calls whom, or who owns state, could be misread | each node's home, each edge's direction | the allowed edges; each state's owner and lifetime | `graph LR` |
| sequence | an operation crosses parts and their order decides correctness | the hops, the transaction boundary, the lock | each failure and what the caller sees; which clock it reads | `sequenceDiagram` |
| frame | a person reads it and the layout carries the meaning | one frame per state, at the floor width | empty, error, the floor width, the light theme, roles not colours | the frame's own characters |
| action table | a person acts, or may not | each state → action → outcome | the control that gates it; what the audit keeps | `stateDiagram-v2` |
| protocol delta | a caller passes something | the `+` and `−` lines, the default | the always-on cost; the retry window; what an old caller sees | the `+` and `−` lines |
| record | anything survives a restart | the shape, the owner, the lifetime | money and time ([`references/money.md`](./money.md)); the migration, and what is not rewritten | `erDiagram` |

A sketch is that notation inside `<pre class="mermaid">`, captioned with its medium: a reader whose surface
renders it sees the drawing, and one without reads the source, which is the sketch either way. Nothing is
vendored, so the document opens offline with no script. A medium with no dialect says why in a clause rather
than borrowing another's graph — a wireframe is not a graph, and a delta is its own two-line drawing.

## Repaired how

A part that moves nothing needs no repair and says `—`. The obligation is owed the moment a part writes state
outside the system's control, or leaves something that only a person can correct:

- **outside the system** — the reference the other side holds, and what is done when the two sides disagree;
- **money** — the reversal, and the reconciliation that pairs it: [`references/money.md`](./money.md);
- **anything a human fixes by hand** — that means the design is unfinished: name the path, or name the tool.

## A law is a part too

An invariant a test enforces — an import rule, a fence over the markup, a budget — is a part, and it is drawn
as a `sequence` of the check plus a `record` of what it holds (the allowlist, the ceiling, the ids). It is not
a page and not a paragraph of intent: the check has hops, and the thing it holds has an owner and a lifetime
like anything else.

## No medium belongs to an architecture

Layered, ports and adapters, event-driven, batch, plugin, screen-first — each is a design way, and each is a
constraint the project already holds. A way is never a section and never a closed list: it enters the
document as a constraint, and it changes which media are owed, not which sections exist. Tie a media name to
one architecture and the taxonomy is back, one level down.
