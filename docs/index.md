# my-pi-agent — a Pi package for working in a terminal

`@gavin-hu/my-pi-agent` is a set of extensions, skills, and themes for
[Pi](https://pi.dev): the coding agent you run from a terminal. It does not fork Pi and
writes no installed file — Pi discovers everything through the package's own manifest, so
the pack upgrades like any other package. Everything in it is optional and independently
switchable.

<img src="./assets/screens/chrome.webp" width="1280" height="685" alt="The my-pi-agent header, footer, and transcript blocks" fetchpriority="high">

## Install

Requires a working Pi installation; `git` on `PATH` is needed by `worktree` and `rewind`,
and everything else degrades or disables cleanly.

```bash
pi install npm:@gavin-hu/my-pi-agent
```

[Install](./install.md) has the pin, the upgrade, what each part costs while it is on, and
how to switch one off.

## What you get

19 extensions, 6 packaged skills, and 2 themes, grouped by the package that ships them: the
base, `@gavin-hu/pi-bytefly`, and three parts that carry one surface each. The
[extension index](./extensions/README.md) lists every one with its tools and commands, and
[Packages](./packages/README.md) has what each part ships, needs, and costs.

The skills (`init`, `preview`, `refactor`, `next` and `doctor` with the base, `board-triage`
with `pi-bytefly-team`) load on demand, and the themes (`bytefly-dark`, `bytefly-light`) are
picked in `/bytefly` or in Pi's own settings.

## Start here

- [Install](./install.md) — add the pack, pin a release, upgrade it.
- [Packages](./packages/README.md) — the four npm names, what each ships, what one costs.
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
