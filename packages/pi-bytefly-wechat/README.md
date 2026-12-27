# @gavin-hu/pi-bytefly-wechat

bytefly's wechat pack: the bridge between Pi and your own WeChat, one account, one owner.

## Install

Requires a working [Pi](https://pi.dev). Install one name, not several:

```bash
pi install npm:@gavin-hu/pi-bytefly-wechat   # this pack, and the base it depends on
pi install npm:@gavin-hu/my-pi-agent          # all four packs, one install
```

It depends on `@gavin-hu/pi-bytefly`, so the install brings the shared library and the settings
screen the bridge's own section is edited in.

## What it ships

`wechat` — the bridge between this Pi session and your own WeChat account: the chat is this
session, so an inbound message starts a turn here and its answer streams back to the phone.
Only the account's owner is answered.

- **Started by hand.** `/wechat login` scans the QR and stores the account; `/wechat start` binds
  the session and opens the long poll; `/wechat stop` closes it and records the stop. A stored
  account alone starts nothing, and a stop survives `/resume`.
- **The control screen.** `/wechat` (or `/wechat status`) opens it in the TUI: `s` stop the turn,
  `c` withdraw the waiting prompt, `t` start/stop the bridge, `l` login, `n` new session, `o`
  logout, `r` refresh, `Esc` close. Outside the TUI it prints a one-line summary. Verbs: `start`,
  `login`, `new`, `status`, `stop`, `cancel`, `history [n]`, `logout`, `help`.
- **The chat's commands.** `/stop` stops the running answer and drops the queue behind it,
  `/cancel` withdraws the waiting prompt, `/status` names the conversation's state and plan mode,
  `/history [n]` prints the session's recent messages, and `/help` lists them. Anything else
  reaches the agent.
- **Prompts from a turn.** A `question`, a plan review, or a tool confirmation is asked in the
  chat with numbered options (or `Other`), matched in English or Chinese, nudged once, and
  cancelled after three minutes of silence, so a plan can be reviewed from the phone.
- **`send_wechat`** messages the owner proactively with exactly one of `text` (1–4000
  characters), `image` (a local path whose bytes sniff as an image), or `file` (a local path sent
  as a document under its base name, even when the bytes are an image). The recipient is always
  the owner. A text send is refused while a turn with the owner runs; an image or a file is
  allowed.

## Configure

The `wechat` section of `bytefly.json` (the project's `.pi/bytefly.json` overrides the agent
directory's):

| Key | Default | What it does |
|---|---|---|
| `maxTurnsPerHour` | `0` | Caps turns per rolling hour; `0` is unlimited. |
| `maxReplyChars` | `4000` | Replies longer than this split into numbered messages. |
| `maxInboundChars` | `8000` | Inbound text longer than this is truncated with a marker. |
| `maxMediaBytes` | `20971520` (20 MiB) | Inbound media past this is skipped; outbound past this is refused. |
| `mediaRetentionDays` | `7` | Inbound files older than this are pruned; `0` keeps every one. |
| `typingIndicator` | `true` | Show typing while a turn is generated. |
| `pollHoldMs` | unset | Ask the server for a shorter long-poll hold (opt-in; 1000–120000, below 1000 clears it). |
| `botAgent` | `pi-wechat` | Observability identifier sent as `base_info.bot_agent`. |
| `channelVersion` | `0.1.0` | Protocol channel version sent as `base_info.channel_version`; a wire identifier independent of this package's version. |
| `cdnBaseUrl` | `https://novac2c.cdn.weixin.qq.com/c2c` | Base URL for CDN media downloads and uploads. |

`/bytefly` edits bytefly's curated settings; the `wechat` keys stay in `bytefly.json`. `pi config`
lists extensions and switches one, and `PI_DISABLED_EXTENSIONS=wechat` turns it off for a run.

## What it needs

- **A WeChat account of your own.** The bridge logs in as you; nothing is sent on your behalf
  until you run `/wechat start`.
- **A person at the keyboard to pair it once.** `/wechat login` draws the QR in the interactive
  terminal, so it needs the TUI; a scan stores the account, and `/wechat start` opens the poller.
- **A long poll while the bridge is up.** State lives under `~/.pi/agent/wechat/`:
  `credentials.json` and `state.json` (cursor, owner, reply token, recently handled ids) are
  `0600`, inbound attachments land in `media/` (`0600`, pruned by `mediaRetentionDays`), and
  `poller.lock` keeps a second Pi session from polling the same account.
- **An owner-only trust boundary.** Only the account's owner is answered, and `send_wechat` always
  addresses that owner. It sends the local file or image the model names through WeChat's
  servers, so treat any content the model reads as able to reach your WeChat unless you keep such
  paths away from it.

## Limits

- One account is polled by one session at a time; a second start is refused.
- A turn's answer is plain text: Markdown markers are flattened, and a long answer is split into
  numbered parts. `/wechat new` is a terminal command — `/new` typed in the chat reaches the agent
  as ordinary text.
- A voice note uses WeChat's own transcript; a voice note without one, and video, are answered as
  unsupported. An expired token shows `wechat expired` on the chip and recovers with
  `/wechat login` then `/wechat start`.

## Learn more

- [bytefly](https://github.com/gavin-hu/my-pi-agent#readme) — the four packs side by side.
- [CHANGELOG](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md) — release history.
- [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md) — build, test,
  and release.
