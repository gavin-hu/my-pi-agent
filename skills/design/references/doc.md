# The design document

A design is a claim about a future state, argued: these constraints must survive, this is what could have
been, this is what will be, and this is what would make it wrong. The claim is one line, the argument is
`Decision`, and what will be is a set of **parts** — each with a medium, an owner and a lifetime, how it
fails, how it is repaired, and what proves it. Ten criteria chose the shape; both the criteria and the
shape come from the same question, so the document below is the one that answers them.

## The ten criteria

| # | Criterion | Met when | Answered by |
|---|---|---|---|
| K1 | first screen | the pick, its cost and its falsifier are read without scrolling | the strip |
| K2 | traceable | every claim has a source or says `assumed`, and the evidence is dated | the `Evidence` line |
| K3 | covered | every constraint is answered and proved, or named `Unmet` with who accepted it | `Unmet` |
| K4 | buildable | every part answers owner · lifetime, failure, repair and proof unaided | the `Shape` rows |
| K5 | falsifiable | the document says what would make it wrong, and that test is step one | `Overturned if` |
| K6 | durable | the options that lost, their cost and blast radius, survive a change of people | the `Decision` rows |
| K7 | reviewable | what the red team asked, folded or accepted, is in the open | the dispositions |
| K8 | agnostic | any design way and any subject fills it with no absence, money and audit included | parts and media |
| K9 | dense | a row where prose would do, a sketch only where the medium earns it | the conventions |
| K10 | bounded and dated | unread sources, unmet constraints, dropped options and conflicts are declared | `Evidence`, `Not doing` |

The mold this document replaced failed seven of the ten; adding a `Proof` section fixed only the proof, and
giving each subject a block kept the absences. Parts alone answer K4 and lose K3, K7 and K10 — the three
that decide whether a document is trusted or merely read. Hence four cheap elements: the strip, the dated
evidence, `Unmet`, and the dispositions.

## The document

````markdown
# Design — <the claim, one line>
*Evidence: read <what> · not read <what> · at `<revision>`*

| The pick | What it costs | What would overturn it |
|---|---|---|
| B: <the placement, named> | <the always-on cost, and what it forecloses> | <the fact that would make it wrong> |

## Problem
<What is true today, and what is wrong with it.>

**Question.** How should <X> <do Y>, given <Z>?

| # | Must remain true | Authority · source |
|---|---|---|
| C1 | <the constraint> | mandated · <the regulation, contract or audit policy> |
| C2 | <the constraint> | chosen · <the file or test that says so> |
| C3 | <the constraint> | assumed · <why nobody sourced it> |

## Decision
|   | Placement | Answers | Cost · forecloses | Deletes | Blast | Effort · wrong |
|---|---|---|---|---|---|---|
| A | <where the decision sits> | C3 | <what it makes harder> | <what goes> | <surfaces> | S · <how it looks wrong> |
| B | <where the decision sits> | C1 C2 | <what it makes harder> | <what goes> | <surfaces> | M · <how it looks wrong> |
| C | <the smallest reversible move> | — | <what waiting costs> | <what goes> | <surfaces> | — · <how it looks wrong> |

**Chosen: B, over A** — decisive constraint **C1** (<its authority>): <the evidence for the margin>.
**Overturned if** <the fact that would make B wrong> — cheapest test: <the test>. That test is the work's
first step.
**Accepted risk:** <what the red team found, and why it was overruled>.
**Unmet:** C2 — accepted by <a name or a role>, because <why>. <Or: none.>
| Finding | Disposition | Why |
|---|---|---|
| <the red team's finding> | folded | <what changed> |
| <another finding> | accepted | <why it was overruled> |

## Shape
| Part | Medium | Owner · lifetime | Fails how | Repaired how | Proved by |
|---|---|---|---|---|---|
| <the part> | <a medium, or `—`> | <who holds it> · <how long it lives> | <what a reader observes> | <what puts it back, or `—`> | <the suite or capture> |

`<medium>` — <what the drawing carries that the row cannot>
```text
<the sketch, in that medium's own characters>
```
<Or: *No sketch: <which part was decided to be unambiguous>.* · *No <medium>: <why nothing changes>.*>

## Proof
| What it settles | Proof | Where it lives |
|---|---|---|
| the overturn: <the fact> | <the cheapest test> | step one of the work |
| C1: <the constraint> | <what shows it holds> | <the suite, the capture or the run> |

## Not doing
- <the dropped option> — revisit if <the trigger>. <The conflict, and who decides it.>
````

## The worked example

It is one way, and the page says so: **the layers below are the example's.** An event-driven design keeps
these sections with a `record` for its log and a `sequence` per handler; a batch design walks its run and
checkpoint; a screen-first design draws a frame per state and no record at all.

````markdown
# Design — take a card payment once per order, and post it to the ledger
*Evidence: read the layering rules, the ledger's posting rules and `orders/store.ts`; not read the
acquirer's settlement calendar · at `a1c4e97`*

| The pick | What it costs | What would overturn it |
|---|---|---|
| B: the service owns the unit of work, posting, audit and outbox in one commit | one service, one port, one ledger call, one outbox | the acquirer already deduplicates — replay one authorization and count |

## Problem
`POST /orders/:id/pay` charges from the controller and writes the order in the same handler, so a retried
request charges twice, a charge that succeeds while the write fails leaves money with no order, and
nothing records who did it.
**Question.** Where do the charge, the posting and the audit record live, given one transaction per
request, a client that retries, and an acquirer that settles on its own calendar?
| # | Must remain true | Authority · source |
|---|---|---|
| C1 | no card data is stored anywhere | mandated · the PCI-DSS scope note |
| C2 | every movement has a double entry that balances | mandated · `ledger/post.ts:14` |
| C3 | one charge per order, however often the client retries | chosen · the incident note: two double charges |
| C4 | one transaction per request, and no partial order | chosen · `orders/store.ts:61` |
| C5 | the domain imports no infrastructure | chosen · the layering test |
| C6 | who did it, and when, survives seven years | mandated · the audit-retention policy |
| C7 | an unmatched charge has somewhere to sit | chosen · the suspense rules |

## Decision
|   | Placement | Answers | Cost · forecloses | Deletes | Blast | Effort · wrong |
|---|---|---|---|---|---|---|
| A | charge in the controller, write in the handler | C4 | the rule is in no layer that sees it | — | the controller | S · double charges |
| B | the service owns the unit of work; a gateway port; posting, audit, order and outbox in one commit | C2 C3 C4 C5 C7 | one service, one port, one ledger call, one outbox | the controller's calls | controller, service, port, adapter, ledger | M · a transaction wrapped round a remote call |
| C | charge, then write, and reconcile nightly | C7 | a charge sits in limbo until the job | the synchronous write | service, port, the batch job | M · a charge with no order until tomorrow |
| D | keep the handler, guard retries in the adapter | — | the rule fits one adapter; C1 and C6 become nobody's | — | the adapter | S · the same bug at the next gateway |
**Chosen: B, over A, C and D** — decisive constraints **C2** and **C6**, which are mandated: the posting
and the audit record are committed with the order, so a charge cannot exist without its double entry or its
actor. Being mandated, neither is the pick's to spend, and neither is C1.
**Overturned if** the acquirer already returns a unique settlement reference — cheapest test: replay one
authorization in the sandbox and count the charges.
**Accepted risk:** a charge can succeed and the commit fail; the reversal path puts it in suspense within
one reconciliation window, and that window is measured.
**Unmet:** C5 — accepted by the platform owner, because the ledger port is named after its adapter.
| Finding | Disposition | Why |
|---|---|---|
| the transaction wraps a remote call | folded | the charge moved outside it; only the commit is held |
| C6 could be met by the ledger's own audit | folded | it records the posting, not who asked for it |

## Shape
| Part | Medium | Owner · lifetime | Fails how | Repaired how | Proved by |
|---|---|---|---|---|---|
| the pay service | sequence | the request · one unit of work | it charges inside its transaction | the retry with the same key | `pay/service.test.ts` |
| the ledger posting | record | the ledger · append-only | a posting without its counterpart | a reversing entry, never an update | the balance suite |
| the suspense account | record | finance, until reconciled | an unmatched charge with no home | the night's reconciliation | the reconciliation suite |
| the gateway port | protocol delta | the service · one order | an adapter leaks a card field outward | the port's contract test | the sandbox suite |

`component graph` — the edges, and the only ones allowed
```text
controller ──▶ service ──▶ domain
                   ├──▶ gateway port ◀── adapter (the acquirer)
                   ├──▶ ledger port  ◀── adapter (the ledger)
                   └──▶ audit port   ◀── adapter (the audit store)
rule: nothing on the right reaches left; the domain knows no port's type (C5)
```
`sequence` — one pay request: which clock, and who may reverse
```text
1 controller  validate → service.pay(orderId, key, actor)
2 service     charge = port.charge(key)                outside any transaction
3 service     tx: order.paid + posting pair + audit(actor) + outbox.event     one commit
4 fails at 2  nothing is written; the client retries the same key (C3)
  fails at 3  the charge reverses into suspense; the night's job pairs it (C7)
  reversal    finance, one actor, appended — never an update
```
`record` — money and time in one place
```text
posting { id, account, amountMinor, currency, direction, effectiveAt, recordedAt, reversalOf }
   minor units + a currency, never a float · append-only · a correction is a reversal
   effectiveAt ≠ recordedAt: what the books say, and when we learned it
```
*No frame: the pay path renders in the client, and no screen changes here.*

## Proof
| What it settles | Proof | Where it lives |
|---|---|---|
| the overturn: the acquirer already deduplicates | replay one authorization, count the charges | step one of the work |
| C2: the books balance | every posting has a counterpart; the day's totals agree | `ledger/balance.test.ts` |
| C4, C6: one commit, with its actor | kill between the charge and the commit, then replay | the replay suite |
| C7: an unmatched charge is repaired | inject an orphan charge; the night's job pairs it | the reconciliation suite |
| the backfill is reconciled | the sum before equals the sum after, by total | the backfill's own check |

## Not doing
- A — revisit only if the layering rule is dropped. D — the guard fits one adapter. A card vault — out of
  scope, since C1 is met by not storing card data.
````

## The conventions

- **A sketch is fenced `text`** and labelled with its medium, so it renders in any reader: characters for a
  layout, `─▶` for a call, `◀` for a callback, `└` `├` for a fork, numbered hops for a walk.
- **One row per option, part or finding.** A prose paragraph inside a section means the table hides a decision.
- **A cell names a role, a mark, a path or an authority — never a colour, a pixel or a number in the
  abstract.** `bad` is a role; `#e5484d` is another project's. **`—` is an answer**: a part that repairs
  nothing says so, and a blank cell is the question skipped.
- **More parts, never more sections.**

## Handing it on

`Problem` maps to a plan's context, `Decision` to its considered options, `Shape` and `Proof` to its design
and verification, `Not doing` to its non-goals. Say which mapping you used; if saving the document is a
write in that project, it is that project's gate's to run, not this one's.
