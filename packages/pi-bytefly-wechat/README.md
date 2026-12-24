# @gavin-hu/pi-bytefly-wechat

bytefly's wechat pack: the bridge between Pi and your own WeChat, one account, one owner.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly-wechat
```

It depends on `@gavin-hu/pi-bytefly`, so the install brings the shared library and the settings
screen the bridge's own section is edited in.

## What it ships

`wechat` — the bridge between a session and your own account: `/wechat` for pairing and control,
`send_wechat` for a text, an image, or a file.

## What it needs

- **A WeChat account of your own.** The bridge logs in as you; nothing is sent on your behalf until
  you run `/wechat start`, and `PI_DISABLED_EXTENSIONS=wechat` stops it for a run.
- **A long poll** while the bridge is up, and state under `~/.pi/agent/wechat/`.
- **A person at the keyboard to pair it once.** The login is a QR code, so the first `/wechat login`
  needs eyes on the terminal or the page.
