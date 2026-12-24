# Install

`@gavin-hu/my-pi-agent` installs like any other Pi package. Pi reads the package's
manifest and loads each extension, skill, and theme from it; the pack writes no
installed file, so an upgrade is a package upgrade and nothing else.

Every extension is on by default and none of them has to be. This page installs the
pack, says what each part costs while it is on, and how to switch one off.

## Requirements

| Requirement | Why |
|---|---|
| [Pi](https://pi.dev) >= 1.11.0 | The host the pack extends. |
| `git` on `PATH` | `worktree` creates real worktrees and `rewind` keeps real snapshots. Without it both refuse cleanly; every other extension still loads. |
| a git repository | The `git` tool reads it, `worktree` branches from it, `codebase` reviews it, and the round (`team`/`card`) requires one. Outside a repository those doors refuse or disable cleanly, while `plan`, `todo` and `goal` still work. |
| Windows, macOS, or Linux | All three are supported and the whole test suite runs on each in CI. |

Everything else is optional and degrades on its own: `web-access` fetches without a
key, `codebase` and `board` need only a loopback socket, `wechat` installs nothing
extra (its `/wechat login` scans a QR code, which needs the interactive terminal UI),
and `notify` falls back to no notification when the OS has no channel.

## Install

```bash
pi install npm:@gavin-hu/my-pi-agent
```

That installs the newest release for the current user. To try the package from a
checkout instead:

```bash
pi install ./
```

To pin a release, install from the tag:

```bash
pi install git:github.com/gavin-hu/my-pi-agent@v0.37.0
```

Start Pi and run `/bytefly`: the control center opens on its Extensions section, where
every loaded extension is a row with a checkbox, `Space` toggles one, `Tab` moves to
Skills and Settings, `/` filters, and `Esc` closes.

### The all-in-one, or a part of it

`@gavin-hu/my-pi-agent` is the all-in-one: nineteen extensions, six skills, three themes, one
install, and it stays published for anyone already on it. It carries the packs' skills in one
`skills/` directory, so the sixth — the team pack's `board-triage` — arrives with it too. The same
work is split by job into four packs, and each of them publishes on its own when one surface is
all a session needs —
[Packages](./packages/README.md) is the page per package, with what each one ships, what it
needs beside it, and what it costs. Two doors, then: the all-in-one when you want everything
and would rather not think about it, and a pack when you want one job.

A part depends on the base, so installing one installs the library it needs — and its own
pages, so the pack's npm card reads:

```bash
pi install npm:@gavin-hu/pi-bytefly-team
```

One thing a part cannot bring itself: the base also ships `serve`, the extension that owns the
session's port, and a page with no port answers `the serve extension is not loaded`. Install
`pi-bytefly` beside `pi-bytefly-code` and the page opens; `team` and `wechat` work on their own.

```bash
pi install npm:@gavin-hu/pi-bytefly npm:@gavin-hu/pi-bytefly-code
```

All five names carry the same version and publish from the same tag, so an install is
never a mix of releases.

## Upgrade

Pi's package manager does it:

```bash
pi update --extensions
```

Once per interactive session the pack also asks Pi's package manager which configured
packages are behind and posts one themed notice naming that command; `PI_OFFLINE` skips
the check and nothing about the session is sent, and
[`bytefly`](./extensions/bytefly.md) has the mechanics.

## What a part costs

| Cost | What brings it | Without it |
|---|---|---|
| a loopback port, bound while a page is open | `serve`, with `codebase`, and `team` and a plan review on it | `/browse`, `/board`, and the browser review |
| a child `pi` process per delegation | `subagent` | delegation |
| a branch and a `git` call | `worktree`, `rewind` | isolation and snapshots |
| a network request | `web-access`, and `bytefly`'s once-a-session update check | search, fetch, and the update notice |
| an OS notification channel | `bytefly`'s `notify` setting | desktop alerts |
| a WeChat account, long-polled | `wechat` | the chat bridge |
| state under `~/.pi/agent/` | `memory`, `team`, `plan`, `job` | what each keeps between runs |

`PI_OFFLINE` turns off the update check alone, without switching `bytefly` off.

## Switch a part off

- **One checkbox.** `Space` on an extension's row in `/bytefly` turns it off; `s`
  switches the scope, so a row can be off for this project only, and `x` drops that
  project override again.
- **For one run.** `PI_DISABLED_EXTENSIONS=todo,job pi` loads the pack without those
  extensions, and [Configuration](./configuration.md#environment-variables) has the
  variable's rules; nothing is written.
- **The whole package.** Pi's `--no-extensions` loads no extension at all, and
  `pi remove npm:@gavin-hu/my-pi-agent` uninstalls the pack.

What a shape needs, for three of them:

| If you want | Keep | Turn off |
|---|---|---|
| plan first, change nothing by accident | `plan`, `todo`, `goal`, `question` | the browser surfaces, `wechat`, `subagent` |
| one window, hand edits, a safe undo | `plan`, `worktree`, `rewind` | `serve`, `codebase`, `team` |
| a team on one repository | `team`, `serve` | `wechat`, `web-access`, `subagent` |

Three things hold when a part is off:

- **A missing part says so.** A page whose extension is switched off refuses with a
  sentence naming the extension rather than binding a rival socket.
- **The files stay.** Settings live in `bytefly.json`, and notes, cards, plans, and jobs
  are files under the agent directory, so switching one back on finds what it saw before.
- **Some parts need another.** The board's page needs `serve` for its port, and the round is
  one switch: with `team` off the cards, the mail and the seat go with it. A build that names
  the older `board` or `session-bus` switch still closes the half each one owned.

## Learn more

- [Configuration](./configuration.md) — where a setting lives, and how to change one.
- [All extensions](./extensions/README.md) — what each one does before you decide.
- [Security](./security.md) — the loopback surfaces, tokens, and the trust boundaries.
