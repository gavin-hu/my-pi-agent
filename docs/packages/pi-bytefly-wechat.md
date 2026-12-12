# pi-bytefly-wechat — the bridge

One extension for one conversation: a WeChat account is paired once, and the session answers
that chat from the phone while it keeps working in the terminal. A message arrives as a turn;
an answer streams back to the sender.

## What it ships

- [`wechat`](../extensions/wechat.md) — the bridge between a session and your own account:
  `/wechat` for pairing and control, `send_wechat` for a text, an image, or a file.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly-wechat
```

It depends on the base, so the install brings the shared library and the settings screen the
bridge's own section is edited in.

## What it needs

- **A WeChat account of your own.** The bridge logs in as you; nothing is sent on your behalf
  until you run `/wechat start`, and `PI_DISABLED_EXTENSIONS=wechat` stops it for a run.
- **A long poll** while the bridge is up, and state under `~/.pi/agent/wechat/`.
- **A person at the keyboard to pair it once.** The login is a QR code, so the first
  `/wechat login` needs eyes on the terminal or the page.

## Learn more

- [`wechat`](../extensions/wechat.md) — pairing, the queue, and what the bridge will not do.
- [Chat from WeChat](../tutorials/first-wechat.md) — pair an account and approve a plan from the phone.
- [Security](../security.md) — the trust boundary a remote surface sits behind.
