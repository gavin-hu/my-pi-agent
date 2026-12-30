# my-pi-agent

**English** · [简体中文](./README.zh-CN.md)

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

[**Landing page**](https://gavin-hu.github.io/my-pi-agent/) — every screen, the four packs and the install command on one page.

**bytefly is a Claude Code alternative, published as Pi packages.** The base,
`@gavin-hu/pi-bytefly`, carries the core loop — plan before you write, delegate to
specialist processes, keep the checkout safe in a worktree, remember across sessions, and
reach the web and your files — and three facets add one surface each:
`@gavin-hu/pi-bytefly-code` browses and reviews a repository as a page,
`@gavin-hu/pi-bytefly-team` runs several sessions on one, and `@gavin-hu/pi-bytefly-wechat`
bridges your own WeChat to the live session. `@gavin-hu/my-pi-agent` installs all four at
once. Nothing is forked and no installed Pi file is written to.

![A Pi terminal wearing bytefly](assets/screens/hero.png)

## Why bytefly

- **Plan, then execute.** A read-only mode turns a task into a reviewed plan file that the
  agent then follows step by step.
- **Delegate and parallelize.** Specialist subagents in their own Pi processes, long builds
  in background jobs.
- **Never wreck the checkout.** Work moves onto its own branch in a `git worktree`, and each
  prompt's first change is snapshotted, so a bad turn is one `/rewind` away.
- **Remember across sessions.** Durable notes live in plain markdown that you can read and
  edit.
- **Reach the web and your files.** Search, fetch, browse, open, and read documents and
  spreadsheets from inside the session.
- **The repository is a page.** The tree, the diff, and a comment that stays on its line.
- **Several sessions, one repository.** Who is here, what is on the board, and the mail
  between sessions.
- **Your phone can join.** One WeChat chat bridged to the live session.

## Install

Requires a working [Pi](https://pi.dev) installation. Install one of these five names — not
all of them:

```bash
pi install npm:@gavin-hu/my-pi-agent         # all four packs in one install — twenty extensions, seven skills and six themes.
pi install npm:@gavin-hu/pi-bytefly          # the alternative itself: the core loop, the shared library and the chrome.
pi install npm:@gavin-hu/pi-bytefly-code     # browse and review the repository as a page.
pi install npm:@gavin-hu/pi-bytefly-team     # the board, the cards and the mail between sessions, with the board-triage skill.
pi install npm:@gavin-hu/pi-bytefly-wechat   # the bridge to your own WeChat — one account, one owner.

# or hold a release (a git source installs the all-in-one):
pi install git:github.com/gavin-hu/my-pi-agent@v0.40.0
```

All five carry one version and publish from the same tag. `git` on `PATH` is needed by
`worktree` and `rewind`; `codegraph` on `PATH` is needed by the `code` tool; the round
(`team`/`card`), the `git` tool and `codebase` reviews need a git repository. Windows, macOS,
and Linux all work, and CI runs the check suite on each — including Windows-gated real-process
checks. On Windows, file modes are inherited profile ACLs and PowerShell/cmd commands are asked
by the capability gate until their grammar exists.
On a fresh install the bytefly palette and header are the package default, without writing
your settings; `/bytefly` changes the look, the currency and the other preferences. A new
project needs no setup command: the session starts with the derived project readiness, and
the missing doors are offered when they matter — the first write in a plain directory asks
to initialize git on `main`, the agent can confirm git or the project check through the
`project` tool, draft `AGENTS.md` through `init`. The board, mail and seat belong to team mode:
`/team join` activates `card` and `team`, and `/team leave` returns the session to solo. If
`git` is missing from `PATH`, readiness reports that blocker and asks for the install instead
of offering an initialization or baseline commit that cannot run. A second session on the same
repository gets one hint to join the round; `/skill:doctor`
prints the full read-only checklist. `pi config` manages extensions and skills.

## What you get

Twenty extensions, seven packaged skills, and six themes, grouped by the package that ships
them:

| Package | Its job |
|---|---|
| [`@gavin-hu/pi-bytefly`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly/README.md) | The core loop, the shared library, the chrome, five skills and six themes. |
| [`@gavin-hu/pi-bytefly-code`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly-code/README.md) | The repository as a page: browse the tree and review a diff line by line, with the `review` skill. |
| [`@gavin-hu/pi-bytefly-team`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly-team/README.md) | The round, the board and the mail — several sessions on one repository, and the `board-triage` skill. |
| [`@gavin-hu/pi-bytefly-wechat`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly-wechat/README.md) | WeChat bridge — one account and one owner, bridged to the live session. |
| `@gavin-hu/my-pi-agent` | All four packs in one install. |

`@gavin-hu/pi-bytefly` extensions: `serve`, `question`, `todo`, `goal`, `plan`, `subagent`,
`job`, `pending`, `web-access`, `file-read` (PDF, DOCX, XLSX), `code` (CodeGraph queries), `git`,
`file-open`, `memory`, `context`, `capability`, `tool-guide`, `bytefly`. Its packaged skills are
`init`, `preview`, `delegate`, `next`, and `doctor`; themes are the four seasons — `bytefly-spring`,
`bytefly-summer`, `bytefly-autumn`, `bytefly-winter` — and the pair `bytefly-cool` and `bytefly-warm`.

`@gavin-hu/pi-bytefly-code` adds the `codebase` extension — one page at `/code`, with a Browse
view and a Review view — and the `review` skill. `@gavin-hu/pi-bytefly-team` adds the `team` extension — the `team` and
`card` tools, the board page at `/team`, and the `board-triage` skill.
`@gavin-hu/pi-bytefly-wechat` adds the `wechat` extension.

## How the packs fit

The base pack works on its own: install only `@gavin-hu/pi-bytefly` and the core loop, the
shared library and the chrome are all there, with no facet required. The three facet packs
depend on the base and add their surfaces through base's contracts — policy effects and rules,
settings rows, readiness rows, footer cells, artifact providers, and their own tools, records
and pages — over the extension event bus. The base never imports or names a facet, so an
absent facet contributes nothing and the base suite passes in a tree holding only the base pack.

## Configuration

Settings live in Pi's `settings.json` and in `bytefly.json` under the agent directory or a
project's `.pi/` directory, the project's file over the global one. `/bytefly` opens the
settings center, which shows the Global and Project layers side by side and takes `s` to
choose the layer a change writes to; `pi config` switches extensions and
skills, and `PI_DISABLED_EXTENSIONS` names an extension to skip for a run. Capability's project policy
in `.pi/bytefly.json` loads only when the project is trusted (`/trust` or `--approve`); its command
trust grants and denials live in the user `bytefly.json` under `capability.grants` and
`capability.denials` and apply only to their repository. Trust controls only that policy load: the capability gate is an effect guardrail, not a
complete permission system or a sandbox, and it still runs in a trusted project; an auto mode does
not bypass it. The table above links
each pack's README, which owns the keys it reads. See [`CHANGELOG.md`](./CHANGELOG.md) for
release history, and [CONTRIBUTING.md](./CONTRIBUTING.md#compatibility-and-stability) for the
public contract and the 1.x compatibility policy.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md).

## License

MIT — see [`LICENSE`](./LICENSE).
