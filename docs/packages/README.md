# Packages

The pack publishes as four npm names, and an all-in-one that carries them.
`@gavin-hu/my-pi-agent` is that all-in-one — the four packs, one install, nineteen extensions,
kept for anyone already on it — and each part publishes alone too, so a session can carry one
surface and nothing else.

| Package | Ships | Its page |
|---|---|---|
| `@gavin-hu/pi-bytefly` | the base: the shared library, five skills, the three themes, and sixteen extensions | [pi-bytefly](./pi-bytefly.md) |
| `@gavin-hu/pi-bytefly-code` | `codebase`: the checkout as a page you browse, diff and comment on | [pi-bytefly-code](./pi-bytefly-code.md) |
| `@gavin-hu/pi-bytefly-team` | `team`: the board, the round, and the mail across sessions, and the `board-triage` skill | [pi-bytefly-team](./pi-bytefly-team.md) |
| `@gavin-hu/pi-bytefly-wechat` | `wechat`: the bridge between a session and your own account | [pi-bytefly-wechat](./pi-bytefly-wechat.md) |

`@gavin-hu/my-pi-agent` is not a second name for the base: it carries all four packs, so it
installs nineteen extensions where the base installs sixteen, and it merges the packs' `skills/`
into one directory, so the team pack's `board-triage` arrives with it as well. Pick it to keep
what an earlier install already had; pick a pack when one surface is all a session needs.

## One version, one tag

All five names carry the same version and publish from the same tag, so an install is never
a mix of releases. A part's `package.json` names the base as a dependency, so installing one
brings the library it was built against.

## What a part needs

- **The base**, for the shared library every extension imports.
- **`serve`** for a browser page. The base ships it, and a page with no port answers
  `the serve extension is not loaded`: `/browse` and `/review` are `codebase`'s, and `/board
  open` is `team`'s. `team` and `wechat` also work without a port — the `/team` and `/mails`
  screens are the terminal's, and the bridge is a long poll.
- **Pi itself.** Nothing here forks it, and no installed Pi file is written to.

## Learn more

- [Install](../install.md) — the pin, the upgrade, and what a part costs while it is on.
- [All extensions](../extensions/README.md) — one page per extension, and every tool and command.
- [Configuration](../configuration.md) — the keys, their defaults, and their bounds.
