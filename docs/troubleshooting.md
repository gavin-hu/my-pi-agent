# Troubleshooting — start from what you see

The sentence your terminal printed, why it happened, the fix, and the page that owns the
detail. Match the wording before the explanation: every row is written from the sentence the
code actually prints.

| What you see | Why | Fix | Detail |
|---|---|---|---|
| `this session has no port` when you open a page | `serve` is switched off, so this session binds no server; every page refuses rather than binding a rival socket | toggle `serve` in `/bytefly`, then run the command again | [`serve`](./extensions/serve.md) |
| `port N is in use — change "port" in the bytefly.json serve section, or stop what answers on it` | `serve.port` pins one number for the session, and another process holds that number | free the port, or set `serve.port` back to `0` so the session picks one | [`serve`](./extensions/serve.md), [configuration keys](./configuration.md#serve--the-sessions-page-server) |
| the chip keeps `✆ wechat expired` | the stored reply token expired, so the account cannot be answered any more | `/wechat login` and scan, then `/wechat start` | [`wechat`](./extensions/wechat.md) |
| `Its contract is signed by somebody who does not hold it.` on `approve`, or the same about a spot-check on `review` | a session cannot sign a card it holds: the gate would be approving itself | release the card, then sign it with `/board sign <id>` at the keyboard — or spend a pen it was lent | [`board`](./extensions/team.md) |
| `That session is running, so only the seat takes a live peer's card back` on `release ... from` | the owner's record says it is running, and a card changes hands through its owner or the seat: a peer takes one only from an owner whose record says quiet or gone | ask the owner to release it, or hold the seat with `/lead take` and reclaim it | [`team`](./extensions/team.md) |
| the footer chip says `lead` while the board's page says `no one holds the seat` | the lease lapses ten minutes after its last renewal, and the chip is the surface that used to keep the word it was last given | read `/lead`: it re-reads the record and names the lapse, and `take` renews it — the chip follows within fifteen seconds | [`team`](./extensions/team.md) |
| `the plan recorded for #N is gone` on `move`, or `its plan is gone` on the card | the plan the card recorded is no longer in the plan store, and the gate re-reads it where the write lands | move the card back to `plan` and record the plan again with `contract` | [`team`](./extensions/team.md), [`plan`](./extensions/plan.md) |
| ``#N cannot be offered to yourself: `claim` takes one.`` on `hand` | an offer writes a message to one peer, so offering a card to yourself is mail in your own inbox without the claim's next step | use `claim` for a card you mean to take | [`team`](./extensions/team.md) |
| a commit deletes a whole file that the checkout still holds, and nothing in the diff says why | the edit that wrote the file and a `git add` of it were issued in one parallel tool block: the edit truncates first, so the add staged the empty file and the write landed after the commit | issue two calls that must be ordered in order, never side by side | `CONTRIBUTING.md` § Branch flow |
| a board write answers `… changed since this process imported them: … therefore restart Pi` | the process imported `lib/workflow`'s rules before they changed on disk, so its next write would apply last night's rule while the card is answered from this morning's | restart Pi: a reload and a new session keep the `lib/` modules the process already holds, so neither re-imports them | [`team`](./extensions/team.md) |
| `/open` refuses with `Path does not exist: <worktree>/…`, or it opened the checkout's copy of a file | the path came from Pi's editor `@` search, which runs on the session cwd and does not follow a worktree, while `/open` resolves against the worktree | type `/open @` and pick from the list, which is the worktree's own | [`file-open`](./extensions/file-open.md) |
| a hand edit to a worktree's `.pi/bytefly.json` changed nothing | Project settings are the repository's, so every reader resolves the document at the checkout's root; the worktree's copy is read by nobody | edit `<checkout>/.pi/bytefly.json`, the file the screen's **Project** scope names | [where a setting lives](./configuration.md#where-a-setting-lives) |
| `recordTypes is not a function` on `team status`, or on the `send` of an `ask` | the pane loads its extensions from a checkout, and a file imported on the first status read came from a later landing than the one beside it | `/reload`, or restart Pi — the entry then re-imports whole | [`team`](./extensions/team.md#limits) |
| `` `find / -name x` walks every volume. `` in `bash` | the walk starts before a line of output can be read, so `-prune` and `-not -path` filter what is printed while every branch is still entered, and the `\| head` on the end cannot stop a zero-match search | name the directory that holds it, or bound the walk: `-maxdepth` by depth, `-xdev` by device — one filesystem, not small | [`capability`](./extensions/capability.md) |

| `ENEEDAUTH` on a publish, which reads like a missing credential | npm checks none of the trusted-publishing setup when it is saved: a wrong repository, workflow filename or environment is accepted silently and fails only here | `NPM_CONFIG_LOGLEVEL=verbose` tells the causes apart — `package not found` means no entry matched this run, and a token in `.npmrc` gives the same error, which is why `setup-node` in the publish workflow carries neither `registry-url` nor `token` | `CONTRIBUTING.md` § Release |
| a trusted-publishing entry that cannot be corrected | npm accepts no edit to an entry: only a delete and a create, up to ten per package | delete the entry and create it again — the first publish must then succeed within two days, or it expires | `CONTRIBUTING.md` § Release |

## If no row fits

An extension's own refusal sentence is the first thing to read when the symptom is not in the
table, because it names what is absent and what that stops. A surface that draws wrong is worth
an [issue](https://github.com/gavin-hu/my-pi-agent/issues) with the sentence it printed.

## Learn more

- [Install](./install.md) — requirements, and what each part costs while it is on.
- [`bytefly`](./extensions/bytefly.md) — the control center and the switches.
- [All extensions](./extensions/README.md) — the page that owns each surface and its limits.
