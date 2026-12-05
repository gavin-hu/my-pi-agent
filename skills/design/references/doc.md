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

One finance change, filled end to end — the strip, the authority column, `Unmet`, the dispositions, five parts
in four media and no frame — is [`references/example.md`](./example.md). Read it when a cell is not obvious;
the skeleton above is the whole template.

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
