# Skills

Packaged workflows, loaded on demand. Each skill is one `SKILL.md` under `skills/` whose
`name` and `description` are advertised to the model; the instructions behind them
load only when a request matches, so a skill costs a sentence of context until it
is used. `/skill:<name>` forces one, which is also the only way to start a skill
that declares `disable-model-invocation`.

- [`init`](./init.md) — create or refresh the project's agent instructions through
  an interview and a plan you approve.
- [`design`](./design.md) — decide a change's design as one document — the pick, the
  parts it is built from, and what would overturn it — writing nothing.
- [`preview`](./preview.md) — render real UI options from the project's own components
  and styles, and return the one you pick.
- [`refactor`](./refactor.md) — audit for duplication, oversized modules, coupling,
  and drift, then carry the refactor you pick.
- [`next`](./next.md) — suggest what to do next from this conversation, or from the
  tree when the conversation is empty.
- [`board-triage`](./board-triage.md) — turn a board's open cards into a prioritized
  wave plan with evidence, without writing.
- [`doctor`](./doctor.md) — check a live session and this package for what is broken or
  degraded, without writing.

Discovery is read-only in the auditing skills: they report and ask, and
nothing is edited, committed, or started before you pick an item.

[`/bytefly`](../extensions/bytefly.md) lists every packaged skill with a checkbox:
switching one off removes it from the model's roster and from `/skill:<name>` for
the next session.
