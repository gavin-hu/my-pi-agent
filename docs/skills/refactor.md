# refactor — find what to refactor, then carry it

`refactor` audits a project or a path for duplication, oversized modules, coupling,
drift, and high-churn code with weak tests, and returns a ranked shortlist with
`path:line` evidence and a verification command per candidate. Discovery is
read-only; once you pick a candidate, it carries a behaviour-preserving refactor
from a stated behaviour contract.

## What you can do

| What you want | What to do |
|---|---|
| Audit the project you are in | `/skill:refactor` |
| Audit one directory or file | `/skill:refactor extensions/plan` |
| Audit several, reported together | `/skill:refactor lib test` |
| Act on a candidate from the shortlist | name it; the audit becomes a handoff |
| Carry one already-agreed refactor | ask for that refactor and skip the shortlist |

## Try it

```text
/skill:refactor extensions/plan
```

The reply states the scope and the file count, then the top three to five
candidates — tier, `path:line` evidence, the read that confirmed it, the structural
change, benefit, risk, effort, and the narrow plus full verification command — then a
ledger giving every file the inventory flagged a disposition: promoted, rejected with its
reason, or not read. No file is touched before you pick one.

## Reference

**The inventory script.** `bun skills/refactor/scripts/inventory.ts <path …>
[--churn-days N] [--limit N]`, resolved against the skill's own directory. It prints
the scope, the languages measured, the size distribution, fan-in, churn over a
stated window, test proximity, and the files past the 90th percentile in any of
them: facts, never a verdict. A `no history`, `unresolved`, or `skipped` line is
repeated in the report rather than read as zero. It needs Bun for the script and git
for the churn window.

**What promotes a signal.** The skill ships a lookup table of nine signals — duplication, size,
coupling, cohesion and drift, change pressure, shotgun surgery, test friction, boundary erosion,
and doc-versus-code drift — and a row becomes a candidate only when its `confirm by` read comes out
wrong: duplication by the history of the copies, size by naming the seams and the callers that
would move, drift by grepping for callers. A file confirmed only by being large is a file nobody
confirmed, and it is dropped with its reason. Before any of that, the skill reads the instruments
your project already runs — a linter, a dead-code checker, a coverage report — and quotes their
command and output, rather than measuring by hand what a tool already measures. A threshold counts
only when it is quoted with the file that states it; with none, the finding rests on a comparison
within the scope, and the report says so.

**Tiers, the report, and its ledger.** **Do next** (contained blast radius, fast verification),
**Worth planning** (higher leverage, more risk, a public surface, or missing tests), and **Leave
it** — no numeric score, because the reasons have to be readable. The report then carries a ledger:
one line per file the inventory listed as an outlier, and nothing else — `promoted`, `rejected:
<why>`, or `not read`. That is what makes a shortlist reviewable, because a file someone read and
found cohesive is then distinguishable from one nobody opened. A bug is reported as a bug, never
smuggled into the list, and a candidate with no test is marked `tests first` as its first step.

**The handoff.** A stated behaviour contract, a recorded baseline, characterisation tests first
when the behaviour is untested, one structural change per step, and no mixed cleanup. At the end,
the exported surface is read back over `git diff -U0`: what that proves is narrow and stated — no
exported declaration line changed unless the contract freed it. A rename behind an unchanged name
is caught by the characterisation test or not at all.

## Limits

- The audit modifies nothing; it ends by asking which candidate to take.
- A behaviour change or a rewrite is not a refactor: it is treated as the design
  change it is.
- It stays inside the working directory unless you name a path outside it, and it
  asks for a real path instead of guessing at a missing one.
- Generated, binary, and secret-bearing files are not read; a scope it cannot read is
  reported as a limitation rather than skipped quietly.
- The signals are heuristics: a deliberate duplicate and a cohesive large module are
  kept out only by reading the callers, so a shortlist is reviewed, not obeyed.

## Learn more

- [`next`](./next.md) — the wider triage; it hands a scoped refactor question here.
- [`design`](./design.md) — a change that alters behaviour is a design, not this.
- [`plan`](../extensions/plan.md) — the read-only mode an audit runs in.
- [`worktree`](../extensions/worktree.md) — where the refactor after the audit lands.
- [`init`](./init.md) — the project's instructions, which set the thresholds a
  finding is measured against.
