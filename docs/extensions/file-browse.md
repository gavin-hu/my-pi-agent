# file-browse — your working directory, in a browser

`/browse` serves the project you are working in to a loopback page and opens it: a
tree, file previews, a fuzzy quick open, and the change list its tags and markers
come from. Nothing on the page writes.

In a wide window the page is a rail and a pane: the tree on the left, folded from the
control at the end of its root row, and the document on the right, its kind, size and
date stated once on the card's own head. Nothing stands between the tree and the window's
edge above it, or between the document and its card: the header is the shell's two rows
as the board draws them — what the page is serving, then the page's one control, the
quick open.

<img src="../../assets/screens/file-browse.png" alt="The file browser: a collapsible tree beside a rendered Markdown file" width="1280" height="1121">

- **Read-only.** The server answers `GET` and `HEAD`, binds `127.0.0.1`, and
  never edits a file.
- **The session's one port**, so a bookmark survives a restart.
- **It follows the session**: enter or leave a worktree and the open page
  re-roots itself on the same URL.
- **It opens where you are.** The tree scrolls itself to the file the page is reading, so a
  click deep in the tree, a quick open, or a pasted link never leaves the sidebar at its top
  — and below 861, where the tree is a band above the document, opening the band does the same.

## What you can do

| What you want | What to do |
|---|---|
| Open the page | `/browse` — at the working directory, `/browse <path>` for a subdirectory, `/browse @<file>` to open that file |
| Jump to a file | `Ctrl+K` (`Cmd+K`), then type part of the path |
| Read Markdown as a page | click the file; the toolbar has a raw view |
| See what a file is | the card's head: its kind, size and date |
| Look at an image | click it — thumbnails are inline in the listing |
| See how much is uncommitted | the **changes** tag in the header, which counts the changed files and their totals |
| Paste a line reference | select lines, then copy the `path:12-30` form |
| Sort a folder | the Name / Size / Modified headers |
| See every key on the page | `?` opens the shortcut sheet |
| Find the address again | `/browse status` |
| Stop the server | `/browse stop`, or close the last tab |

## Try it

```text
/browse
```

The URL is printed and the page opens on the project's port. `Ctrl+K` finds a
file, and the toolbar copies a path, the contents, or a line reference.

[Browse your working directory](../tutorials/first-browse.md) walks the page.

## Reference

**Commands.** `/browse` starts at the working directory, `/browse <path>` at a subdirectory
of it (a path outside is refused), and `/browse @<file>` on that file's page — the `@` and any
quotes unwrapped. `/browse status` prints the root and URL; `/browse stop` closes it.

**Routes.** Everything lives under `/files/`: the tree and a listing
(`/files/browse/<rel>`), a file page (`/files/view/<rel>`, `?raw=1` for source),
raw bytes (`/files/raw/<rel>`), and the JSON calls the page makes for the tree, quick open,
and the reload check. A path under `/files/api/` that matches nothing answers JSON with that
status, as those calls do; every other unmatched path answers the error page.
`/files/events` carries the live status frames.

`/files/diff[/<rel>]?mode=head|staged|worktree` is gone: it moved onto the review page
when that page took over drawing a diff, and nothing here links into that page (`/review`).

In a repository with no commits yet there is no `HEAD` to compare against, so the tag counts
**staged** if you have added something and **worktree** — the files you have written — if not.

**Previews.** Markdown renders as headings, lists, tables, code, and links, with
raw HTML allowlisted: a list with a blank line between its items is still one
list and keeps its start number, a setext heading (`Title` over `-----`) is a
heading, and a multi-line HTML comment is dropped whole. A fence's long row folds
at its spaces, and a run with none in it scrolls. Code files are tokenized for
JavaScript/TypeScript, JSON, CSS, HTML and templates, shell, Python, Java, YAML,
and SQL; the tokenizer carries state across lines. A document reads at the kit's
measure, while its tables, fences and rows take the card's wider column.

The code panel is the one every page that reads a file draws — the review's file view included —
so a long line behaves the same on both: it wraps at the phone width and scrolls above it, and the
panel takes focus so a keyboard can scroll it.

**Sorting and copying.** Directories come first; the sort is remembered per
browser. The toolbar copies a path, the contents, or a `path:12-30` reference for
a selection, and toggles line wrapping — a narrow window wraps by default, and
the button asks for it above that.

**Live status.** While a page is open it patches its own tags and row markers
from `/files/events`: branch, change markers, and the reload hint it shows when
the file or folder it drew changed on disk. The root moving — a worktree switch
— reloads the page onto the new tree.

## Limits

- Loopback only, and no token: any process running as you can read what the page
  serves, exactly as it could from the filesystem. What bounds it is the working
  directory it is rooted at, a server that answers only `GET` and `HEAD`, and the
  `Host` allowlist, with no CORS headers; there is no LAN exposure.
- Live status patches what the page already has. A new file on disk needs the
  page's `⟳ reload`; the check covers the one path the page drew — a file's size
  and modified time, a folder's own entries — and not what is nested inside a
  listed folder.
- The changes tag is a count: the changed files and their totals. It links nowhere, so
  the page works with `code-review` switched off, and a diff is asked for where a diff
  lives (`/review`).
- Files over `maxFileBytes` show a download card; images over `maxThumbBytes` get
  an icon; long listings and diffs are truncated with the cap named.
- A file too tangled to highlight quickly is drawn as plain text with a note under it. The
  scan spends a step budget, so a tokenizer that stops advancing costs the colour and never
  the page: a code view, a raw Markdown view and a truncated file all still arrive.
- It is not a static-file server: the root is confined to the session's working
  directory, and a target must resolve inside it — bar `status` and `stop`, which are commands.
- The quick-open index skips `.git` and `node_modules`: indexing them would spend its
  cap on dependencies. The palette says which folders it did not search, and the tree
  still browses them.

## Settings

| Key | Default | What it does |
|---|---|---|
| `autoOpen` | `true` | Open the browser on start; `false` keeps it headless and only prints the URL. |
| `maxFileBytes` | `1048576` | Larger files show a download card instead of a view. |
| `markdown` | `true` | Render Markdown files as pages. |
| `gitDiff` | `true` | Offer the uncommitted-change markers: the changes tag's count and the row markers. |
| `live` | `true` | Stream live status to open pages. |

The rest — thumbnail, listing, and text caps, `maxIndexEntries`, and `liveIntervalMs` —
are in [configuration](../configuration.md#file-browse--the-local-file-server).
The diff's own two caps (`diffContext`, `maxDiffLines`) belong to `code-review` now, whose
page reads them. To switch the extension off, toggle `file-browse` in `/bytefly`.

Whether `/browse` opens a tab is `serve.autoOpen`, not a `file-browse` key: the same
switch governs `/board`, and it is documented with the page server
([configuration](../configuration.md#serve--the-sessions-page-server)).

## Learn more

- [Browse your working directory](../tutorials/first-browse.md) — the walkthrough.
- [`serve`](../extensions/serve.md) — the server and its port.
- [`worktree`](../extensions/worktree.md) — the checkout the page follows.
