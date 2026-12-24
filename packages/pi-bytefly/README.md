# @gavin-hu/pi-bytefly

The base of the bytefly packs: the shared library, the chrome, and the extensions every other
pack builds on.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly        # the base alone
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

The base is what `@gavin-hu/pi-bytefly-code`, `@gavin-hu/pi-bytefly-team`, and
`@gavin-hu/pi-bytefly-wechat` depend on, so installing any of them brings the shared library,
`serve`, and these extensions with it.

## What it ships

The sixteen extensions: `serve`, `question`, `todo`, `goal`, `plan`, `subagent`, `job`,
`pending`, `web-access`, `file-read` (PDF, DOCX, XLSX), `git`, `file-open`, `memory`, `context`,
`capability`, and `bytefly` (header, footer, transcript blocks, and the control center).

Beside them: the `bytefly-cool` and `bytefly-warm` themes, and five skills — `init`, `preview`,
`refactor`, `next` and `doctor`. The sixth, `board-triage`, ships with
`@gavin-hu/pi-bytefly-team`; the all-in-one carries all six.

## What it needs

Pi, and nothing else. `git` on `PATH` is needed by `worktree` and `rewind`; every other part
degrades or disables cleanly, and a surface with a missing dependency says which one it lost.
