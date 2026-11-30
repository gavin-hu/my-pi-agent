# Troubleshooting — start from what you see

Every page here has a Limits section for the failures of its own surface. This is the index to
them: the sentence your terminal printed, why it happened, the fix, and the page that owns the
detail. Match the sentence before the explanation — the row is written from the wording the
shipped code uses.

| What you see | Why | Fix | Detail |
|---|---|---|---|
| `this session has no port` when you open a page | `serve` is switched off, so this session binds no server; every page refuses rather than binding a rival socket | toggle `serve` in `/bytefly`, then run the command again | [`serve`](./extensions/serve.md) |
| `port N is in use — change "port" in the bytefly.json serve section, or stop what answers on it` | `serve.port` pins one number for the session, and another process holds that number | free the port, or set `serve.port` back to `0` so the session picks one | [`serve`](./extensions/serve.md), [configuration keys](./configuration-reference.md#serve--the-sessions-page-server) |
| the chip keeps `✆ wechat expired` | the stored reply token expired, so the account cannot be answered any more | `/wechat login` and scan, then `/wechat start` | [`wechat`](./extensions/wechat.md) |
| `/bytefly doctor` prints `env disabled` for a row | `PI_DISABLED_EXTENSIONS` names that extension, so it is never loaded, and a disabled row is not probed | drop the name from the variable and restart the session | [`bytefly`](./extensions/bytefly.md), [configuration](./configuration.md#environment-variables) |
| `Its contract is signed by the lead, who does not hold it.` on `approve`, or the same about a spot-check on `review` | a session cannot sign a card it holds: the gate would be approving itself | the lead releases the card and signs it, with the `board` tool or `/board approve <id>` / `/board review <id>` in its own session | [`board`](./extensions/board.md) |
| `/board approve is the lead's: this session is … and team.lead is …` | the words that write are the lead's, and the label they are checked against is the typing session's — a page is served by the lead, so another session cannot sign | type it in the lead's session, or have the lead sign with the `board` tool; `status`, `stop` and `team` stay open to any session | [`board`](./extensions/board.md) |
| `That session is running, so only the lead (…) takes a live peer's card back` on `reclaim` | the owner's record says it is running, and a card changes hands through its owner or the lead: a peer takes one only from an owner whose record says quiet or gone | ask the owner to release it, or have the lead reclaim it | [`board`](./extensions/board.md) |
| `the plan recorded for #N is gone` on `move`, or `its plan is gone` on the card | the plan the card recorded is no longer in the plan store, and the gate re-reads it where the write lands | move the card back to `plan` and record the plan again with `contract` | [`board`](./extensions/board.md), [`plan`](./extensions/plan.md) |
| ``#N cannot be handed to yourself: `claim` takes one.`` on `assign` | a handoff writes a message and records an owner, so `assign` to yourself is mail in your own inbox without the claim's next step | use `claim` for a card you mean to take | [`team`](./extensions/team.md) |
| a commit deletes a whole file that the checkout still holds, and nothing in the diff says why | the edit that wrote the file and a `git add` of it were issued in one parallel tool block: the edit truncates first, so the add staged the empty file and the write landed after the commit | issue two calls that must be ordered in order, never side by side | the staging rule in `CONTRIBUTING.md` § Branch flow, `test/changelog-growth.test.ts` |
| a board write answers `… changed since this process imported them: … therefore restart Pi` | the process imported `lib/workflow`'s rules before they changed on disk, so its next write would apply last night's rule while the card is answered from this morning's | restart Pi: a reload and a new session keep the `lib/` modules the process already holds, so neither re-imports them | [`board`](./extensions/board.md) |

## If no row fits

`run_doctor` — or `/bytefly doctor` in the session — reports what each enabled extension needs at
runtime and what is missing, which is the first thing to read when the symptom is not in the
table. A surface that draws wrong, or a finding that names a binary you know you have, is worth an
[issue](https://github.com/gavin-hu/my-pi-agent/issues) with the sentence it printed: each message
above names the setting or the extension it is about, and an issue that carries it needs no
translation.

## Learn more

- [Install](./install.md) — requirements, pinning a release, and the doctor run after a fresh install.
- [`bytefly`](./extensions/bytefly.md) — the doctor, the control center, and the switches.
- [A minimal install](./minimal-install.md) — what each part costs while it is on.
