# codebase — your checkout in a browser: one page, two drawings

<img src="../../assets/screens/codebase-browse.png" alt="The tree drawing: the switch with Browse current and Review counting 3, the quick open beside it, the file tree in the rail with fold all at its foot, and the listing — .git, docs, src and the three files — with the footer naming the root" width="1280" height="446">

**Browse** and **Review** are two drawings of one working directory on the session's one port: the
first reads the tree and its files, the second a branch, the index or the worktree as a diff you
comment on line by line. Neither writes to your tree — a comment is a draft until you send it, and a
send is a transcript line. Both answer at `/code`, and the switch in the row names each drawing's
own door — `/code/browse` and `/code/review`; the bare `/code` is the landing that re-opens the one
you last read. Whichever command mounts the page first both answer on it, so `/review` after `/browse`
joins it rather than asking for a stop; `/codebase`, `/files` and `/review` are dead.

## What you can do

| What you want | What to do |
|---|---|
| Open the tree at the working directory | `/browse`; `/browse @<file>` for one file; `/browse <path>` for a subdirectory |
| Jump to a file | `Ctrl+K` (`Cmd+K`), then type part of the path |
| Read Markdown as a page | click the file; the head's strip switches to the raw view |
| Open a changed file's diff | the `⋯` menu's **view diff** — drawn only for a file the change index names |
| See how much is uncommitted | the **changes** tag in the header, which the review's end of the switch counts too |
| Copy a line reference | select lines, then the `⋯` menu's copy reference |
| Review everything uncommitted, branch included | `/review`, or `code_review` with `action: "open"` |
| Review one comparison by name, or any two ends | `/review branch`, `/review last`, `/review staged`, `/review worktree`; any pair with `from`/`to` |
| Comment on a line or a range | click a gutter number, then **comment** — or `c`; Shift-click for a range |
| Mark a file read | its **reviewed** box, or `m` |
| Send the notes to the session | **Send feedback**; read them back with `code_review` action `comments` |
| Close a page | `/browse stop`, `/review stop`, `code_review` action `close`, or the last tab leaving |
| Find the address, or every key | `/browse status`; `?` opens the shortcut sheet |

## Try it

```text
/browse
review: my-pi-agent vs origin/main — 5 files
```

`/browse` prints the URL and opens the page on the project's port; `Ctrl+K` finds a file, and the
`⋯` menu at a file's head copies its path, its contents, or a line reference. Press **Send
feedback** in the review page and the session's next turn opens with one line from
[`pending`](./pending.md), the rows under it in the transcript:

```text
[PENDING]
- code-review: 1 review comment sent — `code_review` action "comments"
> code-review: gateway.ts:6-7 · Name the bound where the caller can read it…
```

## Reference

`code_review` has four actions; `/browse` and `/review` drive the two pages.

| Action | What it does |
|---|---|
| `open` | Serve the page and hand back its address; `scope` names a preset, or `from`/`to` spell the two ends |
| `status` | What the page shows: its address, scope, files, comment counts, and the reason when it has no diff |
| `comments` | Every comment the reviewer sent, with file, line, and side |
| `close` | End the page; refused while comments are still drafts |

**Commands.** `/browse` starts at the working directory, `/browse <path>` at a subdirectory (a path
outside is refused), `/browse @<file>` on that file's page — the `@` and any quotes unwrapped.
`/browse status` prints the root and URL; `/browse stop` closes it. `/review` takes a preset name,
or none for the default. Both need `git`, `serve` and a local browser; without `serve` the tool
says the session has no port.

**The six comparisons.** A scope is two ends — `from → to`, each a revision, the index or the
working tree. `change` (the default) is the branch's commits and everything uncommitted as one
change, untracked included; `branch` the commits alone; `last` `HEAD^...HEAD`; `uncommitted` the
tree against `HEAD`; `staged` the index; `worktree` the tree against the index. Two commits
compare from the line they share. The base ref is the `base` key, else the default branch —
`origin/HEAD`'s, else local `main` or `master` through its `origin/` ref — and a ref that does not
resolve, one over 200 characters, or no default branch is refused by name.

**The review page.** One page per session, under `/code/review/`: its id is minted by the first write, so
looking costs nothing, and the token rides the query. The files are the shell's sidebar — a
search, **All** / **Commented**, one row each — beside the diff's column. A comment is a draft
until **Send feedback** sends it, which also writes the one you are typing; **reply** keeps a
comment under its comment, one level deep. It follows its own stream, so a write in one tab
repaints the others, and the last tab leaving ends it 1.5 s later so a reload fits.
**One file at a time.** `?file=<path>` narrows the review page to one file; the head's **view
file** serves the whole file at `/code/review/file?…&line=<n>` — only a listed path, under the reviewed
checkout, in the kit's counted code panel, the same body the browse page draws. A truncated,
binary or unhighlightable file says so. `n` and `p` step this file's hunks, `[` and `]` the
review's.

**One comparison, named.** The row's control says which comparison the diff draws — `whole change`,
`commits only`, `last commit`, `not committed`, `staged only`, `not staged` — and lists the others;
each is an address, so a bookmark or a second tab lands on it. Bare `/review` opens the whole change,
uncommitted work included. **The switch keeps your place:** leaving the diff for the tree and pressing
**Review** again returns to the same comparison and the same file, and **Browse** returns to the folder
that file is in. A crossing back to a review that holds drafts or marks keeps that review, with a line
saying why the other comparison was not drawn, rather than refusing the page.

**The browse page.** Under `/code/`: a listing and the tree, a file page (`?raw=1` for source),
raw bytes, the page's JSON calls, and `/code/events` for live status — one stream for both
drawings, which a tab without the diff's token still follows for the tree's frames, so a view
switch leaves a holder. A changed file's `⋯` menu crosses to its diff, landing on the line you had
selected, and only a file the change index names gets that link. Markdown renders with raw HTML allowlisted; code is tokenized for
JavaScript/TypeScript, JSON, CSS, HTML, shell, Python, Java, YAML and SQL, in the one counted panel
the review's file view draws too — and an open page patches its tags and rows from the stream.

**What a comment anchors to.** A path, a side, and a line the comparison draws — a span's end and
the rows it quotes — checked against the snapshot and refused once the tree moves; a send, a
delete and a mark land anyway. A deleted line's ref says `path:5 (old)`.

<img src="../../assets/screens/codebase-review.png" alt="The diff drawing: one filter head over the shared rail — filter, All/Commented, the review's progress and the file count — the three changed files as rows with their totals, the diff's full column with two draft comments under the lines they name, the comparison control naming the whole change and Send feedback at the control row's right end" width="1280" height="910">

<img src="../../assets/screens/codebase-file.png" alt="The file view: the header names the file's path as the page's subject, the switch marks Review, one control row holding the wrap button, the file's whole text in the kit's counted panel with the sixth line carrying the accent bar, and the footer's comparison" width="1280" height="414">

## Limits

- **Read-only.** Neither page writes a file: the browse server answers `GET` and `HEAD`, binds
  `127.0.0.1`, and never edits; the review's writes are its own comments and marks.
- The review is the session's, and one page per session: a change of comparison is refused while
  the page holds a draft or a mark — one rule for `/review`, the tool and the tabs — and sent
  comments never hold it. An unsent draft stays in the tab, per line.
- At most 200 comments of 2,000 characters, 200 changed files, and 4,000 diff lines per file —
  the whole-file view's cap too, and it names the total when the read was whole. A conflicted file
  is listed and says it is unmerged. A diff past its highlight budget is drawn plain, with a note.
- With no commits yet, `staged` and `worktree` still render; `change`, `branch`, `last` and
  `uncommitted` name the commit they are missing. Long listings and diffs are truncated with the
  cap named, and a file over `maxFileBytes` shows a download card.
- Loopback only. The browse page carries no token: any process running as you can read what it
  serves, as it could from the filesystem, and what bounds it is the root, a server answering only
  `GET` and `HEAD`, and the `Host` allowlist, with no CORS headers.
- **One switch for both drawings.** `/bytefly` toggles `codebase`; with it off neither `/browse` nor
  `/review` is registered.

## Settings

The `codebase` section of `bytefly.json` holds two blocks — `browse` for the tree's caps and live
cadence, `review` for what a review compares and the diff's caps. A block it omits is read from
the old `file-browse` or `code-review` section, then the defaults.

| Block | Keys worth knowing | Defaults |
|---|---|---|
| `browse` | `markdown`, `thumbnails`, `gitDiff`, `live`, `maxFileBytes`, `liveIntervalMs` | all on, 1 MiB, 5 s |
| `review` | `base`, `diffContext`, `maxDiffLines`, `maxFiles` | detect, 3, 4 000, 200 |

Whether a page opens a tab is `serve.autoOpen`, not a key here: one switch governs both.

## Learn more

- [Browse your working directory](../tutorials/first-browse.md) — the walkthrough of that page.
- [`serve`](./serve.md) — the session's one port, which both pages answer on.
- [`pending`](./pending.md) — the line a sent comment arrives on.
- [Configuration](../configuration.md#codebase--the-trees-limits-and-the-diff-a-review-reads).
