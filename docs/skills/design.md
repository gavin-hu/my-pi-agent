# design — write a feature's design before it is planned

`design` is a pass over a feature you have already chosen. It writes **one self-contained HTML document** — a
strip of three cells, the pick, what it costs and what would overturn it, over ten sections in the order a
reader judges a choice — opens it in your browser, and replies with the strip and the file's path. Nothing goes
into the project: the file lands beside the plans your session already keeps.

## What you can do

| What you want | What to do |
|---|---|
| Design a screen, a panel, or a command's output | `/skill:design the run screen for the sync command` |
| Decide where a module or a boundary belongs | `/skill:design where the retry loop should live` |
| Design a flow and the states it lands in | `/skill:design an offline draft that survives a crash` |
| Design a tool's or a function's interface | `/skill:design the sync command's JSON output` |
| Design a stored shape, and its migration | `/skill:design what the run record stores` |
| Design a money movement and its repair path | `/skill:design taking a payment once per order` |
| Red-team a plan you are about to approve | ask it to design the plan's weakest decision |

## Try it

```text
/skill:design an offline draft that survives a crash
```

The reply carries the strip and the path; the document opens in your browser, beginning with that strip and
one line saying what is being asked of you — approve, pick A or B, advise, or read it for information — with
the date, the definition of done and the riskiest assumption beside it. A sign-off line names the disciplines
the change touches, or why it touches none of them.

Then the ten sections:

| § | Section | The question it answers |
|---|---|---|
| 1 | The feature | what a person can now do, its states, and what "done" means |
| 2 | Why now | the evidence, and how the result is measured |
| 3 | Constraints | what must remain true, and who says so |
| 4 | The decision | the placements, the pick, and the cheapest test that would overturn it |
| 5 | The mechanism | the parts, how each fails, how it is repaired, what proves it |
| 6 | Rollout | who flips it, what cannot be rolled back, the signal that turns it off |
| 7 | Risks and assumptions | what could happen, and what we take as true — each with a falsifier |
| 8 | Verification | where each claim is proved, the overturning test first |
| 9 | Out of scope | what was dropped, and the trigger that brings it back |
| 10 | Appendix | the alternatives in full, prior art, the review log |

A **small** change — one surface, nothing stored — returns the strip and sections 1, 4, 5, 8 and 9, and says
so. A medium or larger change returns all ten.

## Reference

**The sketch is Mermaid.** Each part is drawn only if a competent builder could misbuild it from its row
alone, and then in the notation its medium owns: `graph LR` for a component graph, `sequenceDiagram` for a
walk, `stateDiagram-v2` for who may act, `erDiagram` for anything that survives a restart. A frame and a
protocol delta keep their own characters. The source sits in `<pre class="mermaid">`, so a surface with a
renderer draws it and one without shows the source — either way it is the sketch, and the document stays one
file that opens offline with no script.

**Every constraint carries an authority.** `mandated` is from outside the repository — a regulation, a
contract, a platform limit; `chosen` is enforced by the project, so the file or test that says so is named;
`assumed` is nobody's, and says why. A mandated constraint is never spent to buy a cheaper option, and two
that disagree name who decides.

**The pick is falsifiable.** The decisive constraint is named by id, the option it beat, and the fact that
would make it wrong with the cheapest test that shows it — that test is step one of the work, so the build
starts after the risk. Anything the pick does not satisfy is `Unmet`, with a name who accepted it.

**Money has its own page.** When a part writes money, the record rules apply: minor units, a reversal and
never an update, `effectiveAt` beside `recordedAt`, a backfill reconciled by total.

**The neighbours.** `next` and `board-triage` choose what work comes next; `design` decides the design of the
work already chosen; `plan` sequences the result and approves it; `refactor` moves structure while behaviour
stands still.

## Limits

- It writes exactly one file, outside the project, and opens it; a second document is a second pass, not a
  second path.
- It is not an implementation plan: it stops where the remaining choices are cheap to reverse.
- It is not a refactor and not a fix: a change that moves structure while behaviour stands still is a
  refactor, and a bug with a known fix is a fix.
- The template ships no Mermaid renderer; it ships source. Where a surface draws Mermaid, you see the sketch.
- A frame drawn in characters is not a rendered screen: the document names the capture or suite that will
  prove it, and claims no more than that.
- A project with no design system gets a design marked `assumed` where its vocabulary is missing, not an
  invented one.

## Learn more

- [Design system](https://github.com/gavin-hu/my-pi-agent/blob/main/lib/surface/tui/README.md#what-a-screen-must-do) — this pack's own vocabulary of roles, marks and blocks, which a
  design pass reads rather than restates.
- [`plan`](../extensions/plan.md) — the read-only mode and the plan file a design can become.
- [`preview`](./preview.md) — the real rendered options that settle a frame.
- [`next`](./next.md) — what to do next, from this conversation or from the tree.
- [`refactor`](./refactor.md) — the behaviour-preserving change this skill hands over.
