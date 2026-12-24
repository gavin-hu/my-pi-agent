# my-pi-agent

**English** · [简体中文](./README.zh-CN.md)

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

**bytefly is a Claude Code alternative, published as Pi packages.** The base,
`@gavin-hu/pi-bytefly`, carries the core loop — plan before you write, delegate to
specialist processes, keep the checkout safe in a worktree, remember across sessions, and
reach the web and your files — and three facets add one surface each:
`@gavin-hu/pi-bytefly-code` browses, reviews and graphs a repository,
`@gavin-hu/pi-bytefly-team` runs several sessions on one, and `@gavin-hu/pi-bytefly-wechat`
bridges your own WeChat to the live session. `@gavin-hu/my-pi-agent` installs all four at
once. Nothing is forked and no installed Pi file is written to: install the pack, turn off
what you do not want, and keep using Pi unchanged.

This page is the map: one row per extension, and a link to the page that owns it. Each of
those pages under [`docs/extensions/`](./docs/extensions/) says what the extension does, how
to try it, and every name it answers to.

![A Pi terminal wearing bytefly: the goal and todo rails, a card taken on the team's board, the review page codebase serves, the port serve holds, the WeChat bridge in the footer, and the seat, the worktree, the spend and the model](assets/screens/hero.png)

## Contents

- [Why bytefly](#why-bytefly)
- [Install](#install)
- [What you get](#what-you-get)
- [Configuration](#configuration)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Why bytefly

Claude Code gives you one agent in one checkout on one screen. The base pack keeps that
loop and adds the parts a terminal never had; the three facets take it to the repository, to
a team of sessions, and to your phone.

- **Plan, then execute.** A read-only mode turns a task into a reviewed plan file that the
  agent then follows step by step. `pi-bytefly`
- **Delegate and parallelize.** Specialist subagents in their own Pi processes, long builds
  in background jobs. `pi-bytefly`
- **Never wreck the checkout.** The task moves onto its own branch in a `git worktree`, and
  each prompt's first change is snapshotted, so a bad turn is one `/rewind` away.
  `pi-bytefly`
- **Remember across sessions.** Durable notes live in plain markdown that you can read and
  edit. `pi-bytefly`
- **Reach the web and your files.** Search, fetch, browse, open, and read documents and
  spreadsheets from inside the session. `pi-bytefly`
- **The repository is a page.** The tree, the diff, and a comment that stays on its line —
  served in the browser, and a review the model can call. `pi-bytefly-code`
- **Several sessions, one repository.** Who is here, what is on the board, and the mail
  between sessions, so a peer is handed a card instead of a paragraph. `pi-bytefly-team`
- **Your phone can join.** One WeChat chat bridged to the live session, one account, one
  owner — the agent answers where you already are. `pi-bytefly-wechat`

## Install

Requires a working [Pi](https://pi.dev) installation. Install one of these five names — not
all of them — and the sentence beside it says what that name brings; a part depends on the
base for the shared library, and a browser page also needs the base's `serve` extension —
[the install page](./docs/install.md) says which.

```bash
pi install npm:@gavin-hu/my-pi-agent         # all four packs in one install — nineteen extensions, six skills and four themes.
pi install npm:@gavin-hu/pi-bytefly          # the alternative itself: the core loop, the shared library and the chrome.
pi install npm:@gavin-hu/pi-bytefly-code     # browse, review and graph the repository as a page.
pi install npm:@gavin-hu/pi-bytefly-team     # the board, the cards and the mail between sessions, with the board-triage skill.
pi install npm:@gavin-hu/pi-bytefly-wechat   # the bridge to your own WeChat — one account, one owner.

# or hold a release, the whole pack or the base:
pi install git:github.com/gavin-hu/my-pi-agent@v0.37.0
pi install git:github.com/gavin-hu/pi-bytefly@v0.37.0
```

All five carry one version and publish from the same tag, so an install is never a mix of
releases. `git` on `PATH` is needed by [`worktree`](./docs/extensions/git.md) and
[`rewind`](./docs/extensions/git.md); the round (`team`/`card`), the `git` tool and `codebase`
reviews need a git repository, and outside one they refuse or disable cleanly while `plan`,
`todo` and `goal` keep working. Windows, macOS, and Linux all work, and the full check suite
runs on each in CI.

Nothing is forked, and no installed Pi file is written to: Pi discovers the resources through
the `pi` manifest in the package's own `package.json`, so the pack upgrades with Pi like any
other. Then, from inside Pi, `/bytefly` opens the control center, and
[`docs/install.md`](./docs/install.md) walks the first session.

## What you get

Nineteen extensions, six packaged skills, and four themes, grouped by the package that ships
them. Each pack has one job:

| Package | Its job |
|---|---|
| [`@gavin-hu/pi-bytefly`](./docs/packages/pi-bytefly.md) | A Claude Code alternative — the core loop, the shared library, the chrome, five skills and the four themes. |
| [`@gavin-hu/pi-bytefly-code`](./docs/packages/pi-bytefly-code.md) | Code browse, review & graph — the repository as a page. |
| [`@gavin-hu/pi-bytefly-team`](./docs/packages/pi-bytefly-team.md) | Board, card & session-bus — several sessions on one repository, and the `board-triage` skill. |
| [`@gavin-hu/pi-bytefly-wechat`](./docs/packages/pi-bytefly-wechat.md) | WeChat bot — your own WeChat, one account and one owner, bridged to the live session. |
| [`@gavin-hu/my-pi-agent`](./docs/packages/README.md) | All four packs in one install. |

[Packages](./docs/packages/README.md) has what each one ships, what it needs, and what it
costs, and the [extension index](./docs/extensions/README.md) lists every name the pack
registers, by name.

### `@gavin-hu/pi-bytefly` — a Claude Code alternative

| Extension | Group | What it does |
|---|---|---|
| [`plan`](./docs/extensions/plan.md) | plan | Read-only planning: investigate, save a plan, approve it before anything is written. |
| [`subagent`](./docs/extensions/subagent.md) | plan | Delegate a task to a specialist Pi process, alone or in parallel. |
| [`todo`](./docs/extensions/todo.md) | plan | A persistent task list with a one-line widget. |
| [`goal`](./docs/extensions/goal.md) | plan | A session objective kept in view and restated before each turn. |
| [`question`](./docs/extensions/question.md) | plan | Structured questions with labelled options, answered before the turn continues. |
| [`job`](./docs/extensions/job.md) | plan | Long-lived shell commands in the background, and watchers over the lines they write. |
| [`pending`](./docs/extensions/pending.md) | plan | One notice for what the session owes the model: a count per source, and the command that expands it. |
| [`capability`](./docs/extensions/capability.md) | plan | The roster in front of the model each turn, a refusal for a shell program, and a question instead of a script. |
| [`serve`](./docs/extensions/serve.md) | plan | The session's one loopback server, shared by every browser surface. |
| [`git`](./docs/extensions/git.md) | plan | Git without a shell: ten readers and six writers, admitted by the session's mode. |
| [`context`](./docs/extensions/context.md) | plan | See where the context window goes, and compact from the report. |
| [`memory`](./docs/extensions/memory.md) | keep | Durable cross-session notes as human-editable markdown. |
| [`web-access`](./docs/extensions/web-access.md) | reach | Search the web and fetch a page as readable text. |
| [`file-read`](./docs/extensions/file-read.md) | reach | Extract text from a local PDF, DOCX, DOC, ODT, RTF, or XLSX. |
| [`file-open`](./docs/extensions/file-open.md) | reach | Open or reveal a file or directory in the OS-native app. |
| [`bytefly`](./docs/extensions/bytefly.md) | chrome | The visible layer: header, footer, transcript blocks, and the control center. |

**Skills** — packaged workflows loaded on demand: each skill's name and description are
advertised to the model, and its instructions load only when the task matches
(`/skill:<name>` forces one). The [skill index](./docs/skills/README.md) has the rest.

| Skill | What it does |
|---|---|
| [`init`](./packages/pi-bytefly/skills/init/SKILL.md) | Write or refresh the project's agent instructions through an interview and an approved plan. |
| [`preview`](./packages/pi-bytefly/skills/preview/SKILL.md) | Render real UI options from the project's own components and styles, and return one pick. |
| [`refactor`](./packages/pi-bytefly/skills/refactor/SKILL.md) | Audit for duplication, size, coupling, and drift, then carry the refactor you pick. |
| [`next`](./packages/pi-bytefly/skills/next/SKILL.md) | Suggest what to do next from this conversation, or from the tree when it is empty. |
| [`doctor`](./packages/pi-bytefly/skills/doctor/SKILL.md) | Check a live session and the installed packages for what is broken or degraded, without writing. |

**Themes** — [`bytefly-dark`](./packages/pi-bytefly/themes/bytefly-dark.json) is a
GitHub-inspired dark palette,
[`bytefly-light`](./packages/pi-bytefly/themes/bytefly-light.json) its light companion,
[`bytefly-warm`](./packages/pi-bytefly/themes/bytefly-warm.json) a warm dark palette modelled
on Claude Code, and
[`bytefly-cool`](./packages/pi-bytefly/themes/bytefly-cool.json) a Nord-inspired polar-ice
palette whose light canvas follows the system, with optional automatic light/dark switching.
Installing the pack does not change your theme: pick one through `/settings` → **Theme** (or
`/bytefly settings` → **Theme**), or set `"theme"` in Pi's `settings.json` to
`"bytefly-light/bytefly-dark"` for switching.

### `@gavin-hu/pi-bytefly-code` — code browse, review & graph

| Extension | What it does |
|---|---|
| [`codebase`](./docs/extensions/codebase.md) | The working directory as a page: the tree at /browse, a diff at /review, commented line by line. |

### `@gavin-hu/pi-bytefly-team` — board, card & session-bus

| Extension | What it does |
|---|---|
| [`team`](./docs/extensions/team.md) | The round: who is here, what is on the board, and what it says to its peers. |

**Skill** — the one skill the round drives, shipped with the verbs it reads:

| Skill | What it does |
|---|---|
| [`board-triage`](./packages/pi-bytefly-team/skills/board-triage/SKILL.md) | Turn a board's open cards into a prioritized wave plan with evidence, without writing. |

### `@gavin-hu/pi-bytefly-wechat` — WeChat bot

| Extension | What it does |
|---|---|
| [`wechat`](./docs/extensions/wechat.md) | Bridge one WeChat conversation to the live session. |

## Configuration

Every extension setting lives in one document, `bytefly.json`, read from
`<agent-dir>/bytefly.json` and merged with the checkout root's `.pi/bytefly.json` (project
wins), under a top-level section named for the extension. Most extensions need no
configuration at all, and the ones that do are the fifteen preferences a session changes in
`/bytefly`: thirteen rows write `bytefly.json`, while Pi's own **Startup screen** and **Theme**
rows write Pi's `settings.json` and are Global only.
[`docs/configuration.md`](./docs/configuration.md) has the resolution rules, the settings
screen walkthrough, and every key with its type, default, and bounds.

**What runs without being asked.** Once per interactive session, `bytefly` asks Pi's package
manager which configured packages are behind and posts one themed notice naming
`pi update --extensions`; a newer Pi gets one naming `pi update`. Nothing about the session
is sent, and `PI_OFFLINE` skips the check — [`bytefly`'s page](./docs/extensions/bytefly.md)
has the header marker and the cache, [`docs/security.md`](./docs/security.md) the trust
boundaries.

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
| [Packages](./docs/packages/README.md) | Which of the five names do I install, and what does each ship? |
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
