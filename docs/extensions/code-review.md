# code-review — review a diff as a page, line by line

<img src="../../assets/screens/code-review.png" alt="The review page: the changed-file rail as the kit's collapsible sidebar — a search field, an All/Commented switch, and over the rows the file count, how much of the review is marked and the scope's totals — and the diff's full column, two draft comments under the lines they name, a commented file on its warn paper and a reviewed one on its success paper, the scope switch and Send feedback at the control row's right end, and the footer's comparison alone" width="1280" height="910">

A branch, an uncommitted change, or the index, served as a page you can read
line by line and comment on. The comments are the model's next turn — nothing
is written to your tree.

- **Use it for** the change you would review in a terminal, where no note fits.
- **`/review`** serves the page and opens it; **`code_review`** is the model's
  side of it — open, read, and close.

## What you can do

| What you want | What to do |
|---|---|
| Serve a review of everything uncommitted, branch included | `/review`, or `code_review` with `action: "open"` |
| Review one comparison by name, or any two ends | `/review branch`, `/review last`, `/review staged`, `/review worktree`; any pair with `from`/`to` |
| Read one file of it | **view file** on a file's head, which serves its whole text from the review |
| Comment on a line | click a gutter number, then **comment** — or `c` with a line selected |
| Comment on a range | click one gutter, Shift-click another |
| Copy a line reference | select lines, then **copy ref** — it copies `path:12-30` |
| Mark a file read | its **reviewed** box, or `m` |
| Send the notes to the session | **Send feedback** |
| Read what was sent | `code_review` with `action: "comments"` |
| Close the page | `/review stop`, `code_review` with `action: "close"`, or the last tab leaving |

## Try it

```text
/review
review: my-pi-agent vs origin/main — 5 files
review: http://127.0.0.1:4781/review/new?from=origin%2Fmain&to=HEAD
```

Press **Send feedback** in the page; the session's next turn opens with one line from
[`pending`](./pending.md), and the rows sit under it in the transcript:

```text
[PENDING]
- code-review: 1 review comment sent — `code_review` action "comments"
> code-review: gateway.ts:6-7 · Name the bound where the caller can read it…
```

## Reference

`code_review` has four actions; `/review` drives the page.

| Action | What it does |
|---|---|
| `open` | Serve the page and hand back its address; `scope` names a preset, or `from`/`to` spell the two ends |
| `status` | What the page shows: its address, scope, files, comment counts, and the reason when it has no diff |
| `comments` | Every comment the reviewer sent, with file, line, and side |
| `close` | End the page; refused while comments are still drafts |

**The six comparisons.** A scope is two ends — `from → to`, each a revision, the index, or
the working tree. `change` (the default) is the branch's commits and everything
uncommitted as one change, untracked files included; `branch` the commits alone; `last`
`HEAD^...HEAD`; `uncommitted` the tree against `HEAD`; `staged` the index; `worktree` the
tree against the index. Two commits compare from the line they share, so a merged-in base
does not show. Any other pair is spelled `from`/`to` on the page or the tool. The base ref
is the `base` key, else the default branch — `origin/HEAD`'s, else local `main` or
`master`, through its `origin/` ref — and a ref that does not resolve, one over 200
characters, or no default branch at all is refused by name.

**The page.** One page per session, at `/review/`. Its id is minted by the first write, so
looking costs nothing; the token rides the query and the id the address. The address it reports
names the comparison, so a tab opened from it lands on this page: a `/review staged` page does
not ask for the default pair and replace itself. A comment is a draft until **Send feedback**
marks it sent, which also writes the one you are typing; **reply**
keeps a comment under its comment, one level deep, and one whose comment was deleted reads as
one. The files are the shell's sidebar — a search, **All** / **Commented**, one row per file
— folding below 900px; `wrap` wraps at any width, and narrowing hides rows, never sections.
Picking a line opens the bar, and the diff reserves its measured height until the bar closes.
The rail's head carries the facts and the progress; the footer the comparison. It follows its
own stream: a write in one tab repaints the others, and a frame under an open composer is
held. A frame under the send dialog re-reads the list it is about to send; an emptied dialog
stays open saying there is nothing left to send rather than closing under the reader. The
last tab leaving ends it 1.5 s later so a reload fits — and the file view is that same page, so
it holds the same stream and reading a file keeps the review open. Nothing watches the tree: **comment**
asks the revision the page would render now, so a moved diff opens no box; the write refuses.

**One file at a time.** `?file=<path>` turns the page into that one file's diff: the
rail shows that file and an **all files** link back, while the count and the progress
still name the whole scope — `1 of 2 files` for a page drawing one of two — and the
snapshot and its token stay the whole scope's. The head's **view file** serves the
whole file at `/review/file?<the comparison>&path=<rel>&line=<n>`: only a listed path, read
under the reviewed checkout, in the kit's counted code panel — the same body the browse file
page draws, so a long line wraps here exactly as it does there, and the **wrap** button is what
turns it off — landing on the line the link names, with the comparison in its footer and a way
back to the page it left, at that line. A file past the
line cap says how
many of how many lines it showed, when the read was whole; a binary or empty file says so, and a
highlight pass that ran out of steps says that too.
`n` and `p` step this file's
hunks and `[` and `]` the whole review's, each moving the place to the hunk's first
changed line, a third down the diff so the lines above it are read too; a deep link
to a line lands the same way.

<img src="../../assets/screens/code-review-file.png" alt="The file view: the header names the file's path as the page's subject with the repository in its facts corner and only the theme toggle beside it, a control row holding the one wrap button, the file's whole text in the kit's counted panel with the sixth line carrying the accent bar the link landed on, and the footer's comparison alone" width="1280" height="414">

**What a comment anchors to.** A path, a side, and a line the comparison draws — a span's end and the rows
it quotes — checked against the snapshot, refused once the tree moves; a send, a delete and a mark land
anyway. A surviving row anchors to its marked new number; a deleted line's ref says `path:5 (old)`.

## Limits

- The review is the session's. Its comments live as long as the page does; an unsent
  draft stays in this tab, per line, and sending keeps both — notice and `code_review`.
- One page per session. A change of comparison is refused while the page holds a draft or
  a mark, by one rule for `/review`, the tool and the tabs; sent comments never hold it.
- A focused page (`?file=`) hides the other files without forgetting them; a moved diff can
  strand a comment or a draft on a line no hunk shows — it still sends, and is listed to delete.
- At most 200 comments of 2,000 characters each, 200 changed files, and 4,000
  diff lines per file — which is also the whole-file view's cap, and it names the total when
  the read was whole. The page says what a cap left out. A conflicted file is listed and
  says it is unmerged — there are no rows to comment on until it is resolved.
- A diff whose highlight scan runs out of steps is drawn plain, with one note under the
  rows. The comparison, the line numbers and the comments are untouched: what the budget
  costs is the colour, so a lockfile's scan cannot hold the page open.
- In a repository with no commits yet, `staged` and `worktree` still render a page;
  `change`, `branch`, `last` and `uncommitted` name the commit they are missing.
- The page needs `git`, `serve`, and a local browser; without `serve` the tool says
  the session has no port, and a launcher that cannot start is reported with the address.

## Settings

`base`, `diffContext`, `maxDiffLines`, and `maxFiles` come from the `code-review` section of
`bytefly.json` — `maxDiffLines` caps the diff and the whole-file view alike. See
[Configuration reference](../configuration.md#code-review--what-a-review-compares).

## Learn more

- [`serve`](./serve.md) — the session's one port, which the page answers on.
- [`file-browse`](./file-browse.md) — the read-only browser for the whole tree.
- [`plan`](./plan.md) — the other review page: a plan before the code is written.
