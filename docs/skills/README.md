# Skills

Packaged workflows, loaded on demand: each is one `SKILL.md` whose name and description the
model is advertised, so a skill costs a sentence of context until a task matches it.
`/skill:<name>` forces one.

- [`design`](./design.md) — decide a change's design before it is planned: the pick, the constraints with their authority, the parts it is built from, and the test that would overturn it.
- [`preview`](./preview.md) — render real UI options from the project's own components and styles, and return one pick.
- [`init`](./init.md) — write or refresh the project's agent instructions through an interview and an approved plan.
- [`next`](./next.md) — suggest what to do next from this conversation, or from the tree when it is empty.
- [`refactor`](./refactor.md) — audit for duplication, size, coupling, and drift, then carry the refactor you pick.
- [`board-triage`](./board-triage.md) — turn a board's open cards into a prioritized wave plan with evidence, without writing.
- [`doctor`](./doctor.md) — check a live session and this package for what is broken or degraded, without writing.

Discovery is read-only in the auditing skills: they report and ask, and nothing is edited,
committed, or started before you pick an item.

[`/bytefly`](../extensions/bytefly.md) lists every packaged skill with a checkbox: switching
one off removes it from the model's roster and from `/skill:<name>` for the next session.
