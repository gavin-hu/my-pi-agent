# my-pi-agent

**English** · [简体中文](./README.zh-CN.md)

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

`my-pi-agent` is a single [Pi](https://pi.dev) package that adds a curated set
of extensions, skills, and themes to the agent you already use — install the pack, turn
off what you do not want, and keep using Pi unchanged.

This page is the catalog and the setup instructions. Each feature's own page
under [`docs/extensions/`](./docs/extensions/) carries the keys, the commands, and
what you should see.

![A terminal window running the Pi TUI in lead mode: the bytefly header naming Pi and bytefly's versions, three key-hint rows, a nameplated question — what needs my pen? — with its answer naming the card to sign, the card parked on a decision and the card in flight, the board's round reading 6 cards with one awaiting approval and one blocked, the round expanded under it, the one card that turn read behind the rail, a notice that two background jobs finished, the turn rule counting three tools, the goal and todo rails, the input editor with a half-typed request between its two rules, and the two-line footer — the teammate's name behind the join mark, the repository, the branch two commits ahead of its upstream, and the page port above, the session's mode, the context gauge, the priced cost, and the model below](assets/screens/chrome.png)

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
  a shared bus.
- **Never wreck the checkout.** Isolation is one command: the task moves onto its
  own branch in a `git worktree`, and each prompt's first change is snapshotted,
  so a bad turn is one `/rewind` away.
- **Remember across sessions.** Durable notes live in plain markdown that you
  can read and edit.
- **Reach the web and your files.** Search, fetch, browse, open, and read
  documents and spreadsheets from inside the session — and answer a WeChat chat
  through a bridge to the live session.

## Install

Requires a working [Pi](https://pi.dev) installation.

```bash
pi install npm:@gavin-hu/my-pi-agent                        # the latest release
pi install git:github.com/gavin-hu/my-pi-agent@v0.34.0      # a pinned release
```

`git` on `PATH` is needed by [`worktree`](./docs/extensions/git.md) and
[`rewind`](./docs/extensions/git.md); everything else degrades or disables
cleanly. Windows, macOS, and Linux all work, and the full check suite runs on each
in CI.

That is the all-in-one. The pack is also published as four parts —
[`pi-bytefly`](./docs/install.md#one-package-or-a-part-of-it) (the library, skills, themes
and sixteen extensions), `pi-bytefly-code`, `pi-bytefly-team`, and `pi-bytefly-wechat` —
so a session can install one surface instead of all of them. A page-bearing part also wants
the base, which owns the session's `serve`; the install page says which. All five carry one
version and publish from the same tag.

Everything is optional and independently toggleable. Nothing is forked, and no
installed Pi file is written to: Pi discovers the resources through the `pi`
manifest in the package's own `package.json`, so the pack upgrades with Pi like
any other.

Then, from inside Pi:

- `/bytefly` opens the control center: the sixteen preferences a session changes,
  and every loaded extension and skill with its checkbox and one verdict word.
- `/plan <task>` starts a task in read-only planning mode.
- `/plans` is a board of the saved plans — unsigned, approved, closed, unrecorded — and the
  screen it opens manages them.
- `/skill:init` creates or updates the instruction file Pi reads through a short
  interview and a plan you review first.

## What you get

19 extensions, 6 packaged skills, and 2 themes, grouped by the package that ships them:
the base, `@gavin-hu/pi-bytefly` — published too as `my-pi-agent` — and three parts that
carry one surface each. [Packages](./docs/packages/README.md) has what each one ships, what it
needs, and what it costs. Each extension's own page in `docs/extensions/` has the full tool
and command surface, opening with its capabilities.

### Base — plan and delegate

| Extension | Tools and commands | What it does |
|---|---|---|
| [`plan`](./docs/extensions/plan.md) | `plan`, `/plan`, `/plans`, `--plan` | Read-only planning: investigate, then approve before it lands. |
| [`subagent`](./docs/extensions/subagent.md) | `subagent` | Delegate to a specialist agent in its own process: one, parallel, chained, or a declared workflow. |
| [`todo`](./docs/extensions/todo.md) | `todo`, `/todos` | A persistent task list, one in progress, in one line. |
| [`goal`](./docs/extensions/goal.md) | `goal`, `/goal` | An objective kept in a widget and restated each turn. |
| [`question`](./docs/extensions/question.md) | `question` | Ask a question with labelled options, and wait for the answer. |
| [`job`](./docs/extensions/job.md) | `job`, `/jobs`, `watch`, `/watchers` | Run long commands in the background and tail a file or command; a job's outcome reaches its session. |
| [`pending`](./docs/extensions/pending.md) | — | A count per source for pending work, and how to expand it. |
| [`capability`](./docs/extensions/capability.md) | `/capability` | The roster in front of the model, and a refusal instead of a script. |
| [`serve`](./docs/extensions/serve.md) | — | One loopback server for `/board`, `/browse`, and a plan review. |
| [`git`](./docs/extensions/git.md) | `git`, `worktree`, `/worktree` (screen, `enter\|exit\|prune`), `--worktree`, `/rewind`, `↺ N` chip | The repository as one surface: sixteen verbs, an isolated checkout, and the undo. |
| [`context`](./docs/extensions/context.md) | `/context` | Show where the context window goes, and compact from it. |

### Base — keep your work safe

| Extension | Tools and commands | What it does |
|---|---|---|
| [`memory`](./docs/extensions/memory.md) | `memory`, `/memory` | Durable cross-session notes as markdown you can edit. |

### Base — reach the world

| Extension | Tools and commands | What it does |
|---|---|---|
| [`web-access`](./docs/extensions/web-access.md) | `web_search`, `web_fetch` | Search the web and fetch pages as text, with paging and `find`. |
| [`file-read`](./docs/extensions/file-read.md) | `read_doc` | Extract text from a PDF, DOCX, DOC, ODT, RTF, or XLSX, paged. |
| [`file-open`](./docs/extensions/file-open.md) | `/open`, `open_path` | Open or reveal a file or directory in the OS app. |

### Base — chrome and upkeep

| Extension | Tools and commands | What it does |
|---|---|---|
| [`bytefly`](./docs/extensions/bytefly.md) | `/bytefly` (with `settings`, `skills`, `update`, `upgrade` subcommands) | Header, footer, blocks, settings and notifications, plus `bytefly.json`. |

### Team — the round

| Extension | Tools and commands | What it does |
|---|---|---|
| [`team`](./docs/extensions/team.md) | `team`, `card`, `/board`, `/lead`, `/team`, `/mails` (screen) | The round: who is here, what is on the board, and what it says to its peers. |

### Code — the repository page

| Extension | Tools and commands | What it does |
|---|---|---|
| [`codebase`](./docs/extensions/codebase.md) | `/browse`, `code_review`, `/review` | The working directory as a page: the tree, and a diff you comment line by line. |

### WeChat — the bridge

| Extension | Tools and commands | What it does |
|---|---|---|
| [`wechat`](./docs/extensions/wechat.md) | `/wechat`, `send_wechat` | Bridge a WeChat chat to the session: message in, answer out. |

### Skills

Packaged workflows loaded on demand: each skill's name and description are
advertised to the model, and its instructions load only when the task matches
(`/skill:<name>` forces one).

| Skill | What it does |
|---|---|
| [`init`](./packages/pi-bytefly/skills/init/SKILL.md) | Creates or updates the instruction file Pi reads, through an interview and a reviewed plan. |
| [`preview`](./packages/pi-bytefly/skills/preview/SKILL.md) | Renders real UI options and returns the one you pick. |
| [`refactor`](./packages/pi-bytefly/skills/refactor/SKILL.md) | Audits for duplication, oversized modules, coupling, and drift, then carries the refactor you pick. |
| [`next`](./packages/pi-bytefly/skills/next/SKILL.md) | Suggests what to do next from this conversation, or the tree when empty. |
| [`board-triage`](./packages/pi-bytefly/skills/board-triage/SKILL.md) | Turns a board's open cards into a prioritized wave plan. |
| [`doctor`](./packages/pi-bytefly/skills/doctor/SKILL.md) | Checks the live session and this package for what is broken or degraded. |

### Themes

[`bytefly-dark`](./packages/pi-bytefly/themes/bytefly-dark.json) is a GitHub-inspired dark palette
and [`bytefly-light`](./packages/pi-bytefly/themes/bytefly-light.json) its light companion, with
optional automatic light/dark switching. Installing the pack does not change
your theme: pick one through `/settings` → **Theme** (or `/bytefly settings` →
**Theme**), or set `"theme"` in Pi's `settings.json` to
`"bytefly-light/bytefly-dark"` for switching. The screenshot above
uses `bytefly-dark`.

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

Most extensions need no configuration. Every extension setting lives in one
shared document, `bytefly.json`, read from `<agent-dir>/bytefly.json` and
merged with `<cwd>/.pi/bytefly.json` (project wins), under a top-level section
named for the extension. Each extension's page under `docs/extensions/` covers
the behaviour around its keys, and
[`docs/configuration.md`](./docs/configuration.md) has the resolution rules, the
settings screen walkthrough, and every section's keys with their type, default,
and bounds.

Every extension is on by default. To load the pack without some of them, name them
in `PI_DISABLED_EXTENSIONS` (the directory names under [`packages/`](./packages/)):

```bash
PI_DISABLED_EXTENSIONS=todo,job pi -e .
```

The variable only stops those factories from registering, and
[configuration](./docs/configuration.md#environment-variables) has its rules; to
drop the whole package, use Pi's `--no-extensions` or remove it from your settings.

## Documentation

| Guide | What it covers |
|---|---|
| [Documentation site](https://gavin-hu.github.io/my-pi-agent/) | The browser edition: a home page, install and configuration, and a sidebar over every extension page. |
| [Install](./docs/install.md) | Adding the pack, pinning a release, upgrading, and removing it. |
| [Configuration](./docs/configuration.md) | Resolution, the settings screen, and every key with its default and bounds. |
| [Tutorials](./docs/tutorials/README.md) | Seven walkthroughs: a task, a plan, a board, a worktree, a delegation, a browse, and WeChat. |
| [Extension docs](./docs/extensions/) | One page per extension: what it does, how to try it, and the reference half — with a tutorial for each workflow. |
| [Tools and commands](./docs/extensions/README.md#tools-and-commands) | Every tool and slash command the pack registers, by name, with the page that owns it. |
| [Security](./docs/security.md) | Trust boundaries for the loopback and remote surfaces. |
| [Troubleshooting](./docs/troubleshooting.md) | Start from the sentence your terminal printed: the cause, the fix, and the page that owns it. |
| [Design system](./packages/pi-bytefly/lib/surface/tui/README.md) | What the colors, glyphs, and blocks on screen mean, and the rules any surface keeps. |
| [Contributing](./CONTRIBUTING.md) | Setup, the branch flow, the checks, and the release process. |

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](./CONTRIBUTING.md) for
the setup, the worktree branch flow, and the checks a change must pass.

## License

MIT
