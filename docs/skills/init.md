# init — write the project's instructions

`init` creates or refreshes the instruction file Pi reads at the project root —
`AGENTS.md`, or `AGENTS.override.md` when one shadows it — from the repository's own
evidence plus one short interview. It writes nothing until you approve a plan, and it
is the one packaged skill the model cannot start by itself: `/skill:init` is the way in.

## What you can do

| What you want | What to do |
|---|---|
| Give a repository its first `AGENTS.md` | `/skill:init` in that repository |
| Refresh instructions that have gone stale | run it, then approve the edits it proposes |
| Check a file you wrote by hand | run it; an accurate file asks for nothing and writes nothing |
| Consolidate an override and its file | answer the target question, approve the consolidation |
| Start an empty repository honestly | run it; it records what is absent instead of guessing |

## Try it

```text
/skill:init
```

It enters plan mode, fills one evidence sheet from the manifests, docs, tests and CI,
and asks at most four questions that the sheet cannot answer. The plan carries the
draft file, or a before/after diff, with the sheet and each answer's use; approving it
writes the file, and declining it writes nothing. The walkthrough is
[Plan a change](../tutorials/first-plan.md).

## Reference

**Plan mode is mandatory.** The skill enters plan mode if it is not already active and
stops if you decline, rather than writing directly. Its frontmatter carries
`disable-model-invocation: true`, so the model never starts it on its own: a request
that "should set up AGENTS.md" gets an answer, not an interview.

**The sheet.** One table — `field | value | source path:line | resolved|unknown` — over
the stack, every command, the generated and vendored paths, the architecture
boundaries, purpose and audience, traps, isolation, done, dependency and network rules,
the release step, the related instruction files, and `gates`: every test that reads the
instruction file, which are its acceptance tests. A field with no `path:line` stays
unknown and is asked or omitted, never inferred. A large repository gets the schema
handed to `explorer` rather than the instruction "go and look".

**The interview is a lookup.** [`questions.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly/skills/init/references/questions.md)
holds the questions and a table of sets: the sheet's state and unknown fields select a
row, the row names up to four headers in order, and a field the sheet resolved is
dropped. Nothing unknown means no call at all, and there is only ever one call. An
answer that contradicts the code is intent, and the conflict stays visible in the plan.

**The draft and a cold read.** [`draft.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly/skills/init/references/draft.md)
is the file's content rules, `D1`–`D20`, each with the failure it prevents; the plan
cites the range the draft was re-read against. A `reviewer` subagent sees the draft and
the sheet — nothing else — and a finding that is overruled becomes a `## Risks` line
rather than a silence. An accurate-but-verbose file stays verbose: a line changes only
when the evidence or an answer says so.

**Apply and verify.** It writes only the file the approved plan names, reads it back
from disk, re-checks it against the rules, and runs the gate the sheet found. A check
that fails for a reason the instruction file cannot cause is reported as unrelated
rather than blamed on the draft.

## Limits

- No write happens before approval, and plan mode cannot be skipped.
- An accurate file ends with a report: no plan, no approval, no edit.
- It never edits an override above the project root or in the agent directory, and
  never leaves a written `AGENTS.md` shadowed by a root override.
- It does not invent a command from a language's usual tooling: a command with no
  source in the sheet is asked about or left out.
- It reads no secrets, and stops reading a file that looks like a secret store.
- The content rules are a judgement, not a proof; a written file is still a file you
  review.

## Learn more

- [`questions.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly/skills/init/references/questions.md)
  — the question bank and the sets a repository state asks.
- [`draft.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly/skills/init/references/draft.md)
  — the `D1`–`D20` rules the draft is held to.
- [`plan`](../extensions/plan.md) — the read-only mode and the plan file behind it.
- [`question`](../extensions/question.md) — the one call the interview makes.
- [`next`](./next.md) — what to do once the instructions are in place.
