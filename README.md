# my-pi-agent

**English** · [简体中文](./README.zh-CN.md)

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

`my-pi-agent` is a single [Pi](https://pi.dev) package that adds a curated set
of extensions, skills, and themes to the agent you already use — install the pack, turn
off what you do not want, and keep using Pi unchanged.

This page is the map: one row per extension, and a link to the page that owns it. Each of
those pages under [`docs/extensions/`](./docs/extensions/) says what the extension does, how
to try it, and every name it answers to.

![A terminal window running the Pi TUI wearing bytefly: the header naming Pi v1.10.0 and bytefly v0.35.0, three key-hint rows, a nameplated question — who draws the transcript blocks, pi or the pack? — with its one-line answer, the pack's own edit block for src/greet.ts with its +1 −1 count and a four-line diff drawing the changed line struck and added, a notice counting two finished jobs, the turn rule counting one tool, the goal and todo rails, the composer's half-typed line, and the two-line footer naming the seat, the directory, the branch two commits ahead of its upstream, the session's mode, the context gauge, the priced cost, and the model](assets/screens/chrome.png)

## Contents

- [Why this pack](#why-this-pack)
- [Install](#install)
- [What you get](#what-you-get)
- [What runs on its own](#what-runs-on-its-own)
- [Configuration](#configuration)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Why this pack

Pi ships a small, sharp core. This package is the layer on top for people who
want the agent to *think first and work safely*:

- **Plan, then execute.** A read-only mode turns a task into a reviewed plan
  file that the agent then follows step by step.
- **Delegate and parallelize.** Specialist subagents in their own Pi processes,
  long builds in background jobs, and several sessions on one repository through
  the round — a board, the mail between sessions, and one seat that signs.
- **Never wreck the checkout.** Isolation is one command: the task moves onto its
  own branch in a `git worktree`, and each prompt's first change is snapshotted,
  so a bad turn is one `/rewind` away.
- **Remember across sessions.** Durable notes live in plain markdown that you
  can read and edit.
- **Reach the web and your files.** Search, fetch, browse, open, and read
  documents and spreadsheets from inside the session — and answer a WeChat chat
  through a bridge to the live session.

## Install

Requires a working [Pi](https://pi.dev) installation. Install one of these five names — not
all of them — and the sentence beside it says what that name brings; a part also wants the
base, which owns the session's `serve`, and [the install page](./docs/install.md) says which.

```bash
pi install npm:@gavin-hu/my-pi-agent         # The all-in-one: the base pack and its three facets — nineteen extensions, six skills and two themes in one install.
pi install npm:@gavin-hu/pi-bytefly          # The base of the bytefly packs: the shared library, the chrome, and the extensions every other pack builds on.
pi install npm:@gavin-hu/pi-bytefly-code     # bytefly's code pack: the repository as a page — browse, diff and review, with comments that stay on the line.
pi install npm:@gavin-hu/pi-bytefly-team     # bytefly's team pack: the board, the round and the mail — one card at a time, with the lead's own signature.
pi install npm:@gavin-hu/pi-bytefly-wechat   # bytefly's wechat pack: the bridge between Pi and your own WeChat, one account, one owner.

# or hold a release, the whole pack or the base:
pi install git:github.com/gavin-hu/my-pi-agent@v0.35.0
pi install git:github.com/gavin-hu/pi-bytefly@v0.35.0
```

All five carry one version and publish from the same tag, so an install is never a mix of
releases. `git` on `PATH` is needed by [`worktree`](./docs/extensions/git.md) and
[`rewind`](./docs/extensions/git.md); everything else degrades or disables cleanly. Windows,
macOS, and Linux all work, and the full check suite runs on each in CI.

Nothing is forked, and no installed Pi file is written to: Pi discovers the resources through
the `pi` manifest in the package's own `package.json`, so the pack upgrades with Pi like any
other. Then, from inside Pi, `/bytefly` opens the control center, and
[`docs/install.md`](./docs/install.md) walks the first session.

## What you get

19 extensions, 6 packaged skills, and 2 themes, grouped by the package that ships them:
the base, `@gavin-hu/pi-bytefly`, the three that carry one surface each, and
`@gavin-hu/my-pi-agent`, the all-in-one over all four. [Packages](./docs/packages/README.md)
has what each one ships, what it needs, and what it costs, and the
[extension index](./docs/extensions/README.md) lists every name the pack registers, by name.

### Base — plan and delegate

| Extension | What it does |
|---|---|
| [`plan`](./docs/extensions/plan.md) | Read-only planning: investigate, save a plan, approve it before anything is written. |
| [`subagent`](./docs/extensions/subagent.md) | Delegate a task to a specialist Pi process, alone or in parallel. |
| [`todo`](./docs/extensions/todo.md) | A persistent task list with a one-line widget. |
| [`goal`](./docs/extensions/goal.md) | A session objective kept in view and restated before each turn. |
| [`question`](./docs/extensions/question.md) | Structured questions with labelled options, answered before the turn continues. |
| [`job`](./docs/extensions/job.md) | Long-lived shell commands in the background, and watchers over the lines they write. |
| [`pending`](./docs/extensions/pending.md) | One notice for what the session owes the model: a count per source, and the command that expands it. |
| [`capability`](./docs/extensions/capability.md) | The roster in front of the model each turn, a refusal for a shell program, and a question instead of a script. |
| [`serve`](./docs/extensions/serve.md) | The session's one loopback server, shared by every browser surface. |
| [`git`](./docs/extensions/git.md) | Git without a shell: ten readers and six writers, admitted by the session's mode. |
| [`context`](./docs/extensions/context.md) | See where the context window goes, and compact from the report. |

### Base — keep your work safe

| Extension | What it does |
|---|---|
| [`memory`](./docs/extensions/memory.md) | Durable cross-session notes as human-editable markdown. |

### Base — reach the world

| Extension | What it does |
|---|---|
| [`web-access`](./docs/extensions/web-access.md) | Search the web and fetch a page as readable text. |
| [`file-read`](./docs/extensions/file-read.md) | Extract text from a local PDF, DOCX, DOC, ODT, RTF, or XLSX. |
| [`file-open`](./docs/extensions/file-open.md) | Open or reveal a file or directory in the OS-native app. |

### Base — chrome and upkeep

| Extension | What it does |
|---|---|
| [`bytefly`](./docs/extensions/bytefly.md) | The visible layer: header, footer, transcript blocks, and the control center. |

### Team — the round

| Extension | What it does |
|---|---|
| [`team`](./docs/extensions/team.md) | The round: who is here, what is on the board, and what it says to its peers. |

### Code — the repository page

| Extension | What it does |
|---|---|
| [`codebase`](./docs/extensions/codebase.md) | The working directory as a page: the tree at /browse, a diff at /review, commented line by line. |

### WeChat — the bridge

| Extension | What it does |
|---|---|
| [`wechat`](./docs/extensions/wechat.md) | Bridge one WeChat conversation to the live session. |

### Skills

Packaged workflows loaded on demand: each skill's name and description are
advertised to the model, and its instructions load only when the task matches
(`/skill:<name>` forces one). The [skill index](./docs/skills/README.md) has the rest.

| Skill | What it does |
|---|---|
| [`init`](./packages/pi-bytefly/skills/init/SKILL.md) | Creates or updates the instruction file Pi reads, through an interview and a reviewed plan. |
| [`preview`](./packages/pi-bytefly/skills/preview/SKILL.md) | Renders real UI options and returns the one you pick. |
| [`refactor`](./packages/pi-bytefly/skills/refactor/SKILL.md) | Audits for duplication, oversized modules, coupling, and drift, then carries the refactor you pick. |
| [`next`](./packages/pi-bytefly/skills/next/SKILL.md) | Suggests what to do next from this conversation, or the tree when empty. |
| [`board-triage`](./packages/pi-bytefly-team/skills/board-triage/SKILL.md) | Turns a board's open cards into a prioritized wave plan. |
| [`doctor`](./packages/pi-bytefly/skills/doctor/SKILL.md) | Checks the live session and this package for what is broken or degraded. |

### Themes

[`bytefly-dark`](./packages/pi-bytefly/themes/bytefly-dark.json) is a GitHub-inspired dark palette
and [`bytefly-light`](./packages/pi-bytefly/themes/bytefly-light.json) its light companion, with
optional automatic light/dark switching. Installing the pack does not change
your theme: pick one through `/settings` → **Theme** (or `/bytefly settings` →
**Theme**), or set `"theme"` in Pi's `settings.json` to
`"bytefly-light/bytefly-dark"` for switching. The screenshot above uses `bytefly-dark`.

Frames come from [`assets/screens/`](./assets/screens/), and the pages under
[`docs/extensions/`](./docs/extensions/) use them where a screen shows what the
extension does. Every tool block is one PNG under
[`assets/tools/`](./assets/tools/): `bun run capture:tool-pngs` writes them, each
block drawn by the renderer that ships with it.

## What runs on its own

Once per interactive session, `bytefly` asks Pi's package manager which
configured packages are behind and posts one themed notice naming
`pi update --extensions`; a newer Pi gets one naming `pi update`. Nothing about
the session is sent, and `PI_OFFLINE` skips the check —
[`bytefly`'s page](./docs/extensions/bytefly.md) has the header marker and the
cache, [`docs/security.md`](./docs/security.md) the trust boundaries.

## Configuration

Every extension setting lives in one document, `bytefly.json`, read from
`<agent-dir>/bytefly.json` and merged with the checkout root's `.pi/bytefly.json` (project
wins), under a top-level section named for the extension. Most extensions need no
configuration at all, and the ones that do are the sixteen preferences a session changes in
`/bytefly`, each of which is one key here.
[`docs/configuration.md`](./docs/configuration.md) has the resolution rules, the settings
screen walkthrough, and every key with its type, default, and bounds.

Every extension is on by default. To load the pack without some of them, name them in
`PI_DISABLED_EXTENSIONS`, by the directory under
[`packages/*/extensions/`](./packages/pi-bytefly/extensions/):

```bash
PI_DISABLED_EXTENSIONS=todo,job pi -e .
```

The variable only stops those factories from registering, and
[configuration](./docs/configuration.md#environment-variables) has its rules; to
drop the whole package, use Pi's `--no-extensions` or remove it from your settings.

## Documentation

| Guide | The question it answers |
|---|---|
| [Documentation site](https://gavin-hu.github.io/my-pi-agent/) | The same pages in a browser, with a sidebar over all of them. |
| [Install](./docs/install.md) | How do I add it, pin a release, upgrade it, or take it away? |
| [Configuration](./docs/configuration.md) | Where does a setting live, and what does this key do? |
| [Tutorials](./docs/tutorials/README.md) | Walk me through one task, from first prompt to finished. |
| [Extension docs](./docs/extensions/) | What does this one do, and what can I type? |
| [Security](./docs/security.md) | What does it open on my machine, and what is each surface gated by? |
| [Troubleshooting](./docs/troubleshooting.md) | My terminal printed a sentence — what now? |
| [Design system](./packages/pi-bytefly/lib/surface/tui/README.md) | What do the colors, glyphs, and blocks mean? |
| [Contributing](./CONTRIBUTING.md) | How do I change the pack itself? |

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](./CONTRIBUTING.md) for
the setup, the worktree branch flow, and the checks a change must pass.

## License

MIT
