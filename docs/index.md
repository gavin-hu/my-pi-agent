# my-pi-agent — a Pi package for working in a terminal

`@gavin-hu/my-pi-agent` is a set of extensions, skills, and themes for
[Pi](https://pi.dev): the coding agent you run from a terminal. It does not fork Pi and
writes no installed file — Pi discovers everything through the package's own manifest, so
the pack upgrades like any other package. Everything in it is optional and independently
switchable.

<img src="./assets/screens/chrome.webp" width="1280" height="964" alt="The my-pi-agent header, footer, and transcript blocks" fetchpriority="high">

## Install

Requires a working Pi installation; `git` on `PATH` is needed by `worktree` and `rewind`,
and everything else degrades or disables cleanly.

```bash
pi install npm:@gavin-hu/my-pi-agent
```

[Install](./install.md) has the pin, the upgrade, what each part costs while it is on, and
how to switch one off.

## What you get

22 extensions, 7 packaged skills, and 2 themes, grouped by the work they serve: plan and
delegate, keep your work safe, reach the world, and the chrome around it. The
[extension index](./extensions/README.md) lists every one with its tools and commands, and
the [README](https://github.com/gavin-hu/my-pi-agent#what-you-get) carries the same catalog.

The skills (`init`, `design`, `preview`, `refactor`, `next`, `board-triage`, `doctor`) load
on demand, and the themes (`bytefly-dark`, `bytefly-light`) are picked in `/bytefly` or in
Pi's own settings.

## Start here

- [Install](./install.md) — add the pack, pin a release, upgrade it.
- [Track your first task](./tutorials/first-task.md) — the one flow every other page assumes.
- [All tutorials](./tutorials/README.md) — seven walkthroughs, one flow each.
- [Configuration](./configuration.md) — where a setting lives, and every key.
- [Security](./security.md) — what the pack opens on your machine.

## Where to get help

A surface that does not work has one page: [Troubleshooting](./troubleshooting.md) starts
from the sentence the terminal printed and names the fix. The
[repository](https://github.com/gavin-hu/my-pi-agent) carries the
[changelog](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md), the
[issue tracker](https://github.com/gavin-hu/my-pi-agent/issues), and the
[contributor guide](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md).
