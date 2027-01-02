# @gavin-hu/pi-bytefly-code

bytefly's code pack: the repository as a page — browse, diff and review, with comments that stay
on the line.

![The code page's Browse view: a repository tree beside the rendered source of one file](../../site/assets/screens/code-browse-warm.webp)

## Install

Requires a working [Pi](https://pi.dev). Install one name, not several:

```bash
pi install npm:@gavin-hu/pi-bytefly-code   # this pack, and the base it depends on
pi install npm:@gavin-hu/my-pi-agent       # all four packs, one install
```

It depends on `@gavin-hu/pi-bytefly`, so the install brings the shared library and `serve`, the
extension that binds the page's port. Then `/browse` opens the tree, and `/review` the diff.

## What it ships

`codebase` — two pages at `/code` with separate lifetimes:

- **Browse** (`/code`) — the working directory as a tree: text, Markdown and images, a quick-open
  index, and the uncommitted-change chip when the directory sits in a repository. Each tree page
  is a workspace page keyed by its canonical root on a shared server: `/new`, `/reload`,
  `/resume` and `/fork` hand the old runtime off and the replacement session resumes the same
  root and port with its own code; a worktree switch opens/adopts the next root's page without
  re-rooting anybody else's page, and `/browse stop` ends the session's current root page. It
  serves no review routes.
- **Review** (`/code/review`) — a comparison drawn file by file and commented line by line; a
  reviewer's `Send feedback` arrives as a notice at the next turn. Six presets name the
  comparison: `change` (the whole change, the default), `branch`, `last`, `uncommitted`,
  `staged` and `worktree`; the tool's `open` also takes the two sides as `from` and `to`. The
  review is its own session-scoped page: it can be open beside the tree on the session's port,
  keeps that session's fixed review seam, and ends with the session or `/review stop`.

Its doors: `/browse [path | status | stop]`, `/review [preset | status | stop]`, and the
`code_review` tool for the session — `open`, `status`, `comments` (the notes a reviewer sent) and
`close`.

![The code page's Review view: a diff with comments anchored to the lines they read](../../site/assets/screens/code-review-warm.webp)

The `review` skill — review a branch, diff or working tree before it lands: read the change
against the project's instructions, plan acceptance and tests, and return ranked findings with
`path:line` evidence. It can open the Review page for a person's line comments, and it is
read-only: it never fixes or commits.

## Configure

The `codebase.browse` and `codebase.review` blocks of `bytefly.json` (the old `file-browse` and
`code-review` sections are still read): caps on file size, rendered lines, entries and changed
files; whether Markdown, thumbnails and the live status stream are on; the `base` a `branch`
review compares against. The port is the base's `serve.port`. `pi config` lists extensions and
switches one, and `PI_DISABLED_EXTENSIONS=codebase` turns the pack off for a run. The `codebase`
keys stay in `bytefly.json`; `/bytefly` edits bytefly's curated settings.

## What it needs

- **The base**, for the library and `serve`, which both doors require. With `serve` disabled — or
  with no port to bind — a door refuses with `the serve extension is not loaded, so this session
  has no port` before writing page state.
- **A checkout** for Review: outside a git repository Browse still reads the working directory,
  while a comparison answers `the working directory is not a git repository`.

## Learn more

- [bytefly](https://github.com/gavin-hu/my-pi-agent#readme) — the four packs side by side.
- [CHANGELOG](https://github.com/gavin-hu/my-pi-agent/blob/main/CHANGELOG.md) — release history.
- [CONTRIBUTING](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md) — build, test,
  and release.
