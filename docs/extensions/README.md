# Extensions

One page per extension, in the order the
[catalog](https://github.com/gavin-hu/my-pi-agent#what-you-get) lists them. Every page
opens with what you can do with it, then how to try it, then one reference half — the
commands, the keys, the limits, and the settings worth changing.

- [`plan`](./plan.md) — read-only planning: investigate, save a plan, approve it before anything is written.
- [`subagent`](./subagent.md) — delegate a task to a specialist Pi process, alone or in parallel.
- [`todo`](./todo.md) — a persistent task list with a one-line widget.
- [`goal`](./goal.md) — a session objective kept in view and restated before each turn.
- [`question`](./question.md) — structured questions with labelled options, answered before the turn continues.
- [`job`](./job.md) — long-lived shell commands in the background, and watchers over the lines they write.
- [`pending`](./pending.md) — one notice for what the session owes the model: a count per source, and the command that expands it.
- [`session-bus`](./session-bus.md) — coordinate parallel Pi sessions on one repository.
- [`serve`](./serve.md) — the session's one loopback server, shared by every browser surface.
- [`board`](./board.md) — one shared feature board per repository, with the two signs a card needs.
- [`team`](./team.md) — the round over that board: who is here, and the name a session answers to.
- [`git`](./git.md) — git without a shell: ten readers and six writers, admitted by the session's mode.
- [`context`](./context.md) — see where the context window goes, and compact from the report.
- [`worktree`](./worktree.md) — work in an isolated git worktree on its own branch.
- [`rewind`](./rewind.md) — snapshot before each prompt's first change, then restore code or conversation.
- [`memory`](./memory.md) — durable cross-session notes as human-editable markdown.
- [`web-access`](./web-access.md) — search the web and fetch a page as readable text.
- [`file-browse`](./file-browse.md) — a loopback, read-only browser rooted at the working directory.
- [`code-review`](./code-review.md) — review a diff as a page, comment line by line, and send the notes to the session.
- [`file-read`](./file-read.md) — extract text from a local PDF, DOCX, DOC, ODT, RTF, or XLSX.
- [`file-open`](./file-open.md) — open or reveal a file or directory in the OS-native app.
- [`wechat`](./wechat.md) — bridge one WeChat conversation to the live session.
- [`bytefly`](./bytefly.md) — the visible layer: header, footer, transcript blocks, and the control center.

The template every page follows is
[`CONTRIBUTING.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md#writing-an-extension-page).

## Tools and commands

Every name this pack puts in front of you, by name. A **tool** is what the model calls;
a **command** is what you type. Each row links to the page that owns it, and Pi's own
built-in tools are not repeated here.

## Tools

| Tool | Extension | What it does |
|---|---|---|
| `board` | [board](./board.md) | The shared feature board as a collection: read it, add a card, take the seat, sweep. |
| `card` | [board](./board.md) | One card by its id — see [`card`](./card.md): take it, contract it, present it, move it, close it. |
| `code_review` | [code-review](./code-review.md) | Serve a diff as a review page, read what the reviewer sent, and close it. |
| `git` | [git](./git.md) | Git without a shell: the ten readers and the six writers, admitted by the session's mode. |
| `goal` | [goal](./goal.md) | The session's one objective, kept in view and restated before each turn. |
| `job` | [job](./job.md) | Start a long shell command, then read its log, wait on it, or kill it. |
| `memory` | [memory](./memory.md) | Durable notes for later sessions, as markdown you can edit. |
| `open_path` | [file-open](./file-open.md) | Open or reveal a file or directory in the OS application that owns it. |
| `plan` | [plan](./plan.md) | Read-only planning: investigate, save a plan, wait for approval before writing. |
| `question` | [question](./question.md) | Ask you a question with labelled options and wait for the answer. |
| `read_doc` | [file-read](./file-read.md) | Extract text from a local PDF, DOCX, DOC, ODT, RTF, or XLSX. |
| `send_wechat` | [wechat](./wechat.md) | Send a text, an image, or a file to the WeChat account owner. |
| `session` | [session-bus](./session-bus.md) | Who is here, the mail between sessions, and the claims a card takes. |
| `subagent` | [subagent](./subagent.md) | Delegate a task to a specialist Pi process, alone, in parallel, or in a chain. |
| `todo` | [todo](./todo.md) | The task list, with one item in progress at a time. |
| `watch` | [job](./job.md) | Tail a file or a command and match each new line against patterns. |
| `web_fetch` | [web-access](./web-access.md) | Fetch a URL as readable text, with paging and passage finding. |
| `web_search` | [web-access](./web-access.md) | Search the web and return an answer or a list of results. |
| `worktree` | [worktree](./worktree.md) | An isolated git worktree on its own branch, for one task. |

## Commands

| Command | Extension | What it does |
|---|---|---|
| `/board` | [board](./board.md) | Print the board, serve its page, and give a card either signature. |
| `/lead` | [board](./board.md) | Report the seat; `/lead take` takes or renews it, `/lead drop` gives it back. |
| `/browse` | [file-browse](./file-browse.md) | Serve the working directory as a loopback page and open it. |
| `/bytefly` | [bytefly](./bytefly.md) | The control center: extensions, settings, skills, and update. |
| `/context` | [context](./context.md) | Show what the context window holds, and compact from the report. |
| `/goal` | [goal](./goal.md) | Set, finish, or clear the session objective. |
| `/jobs` | [job](./job.md) | One screen of running jobs and recent ones, with their logs. |
| `/memory` | [memory](./memory.md) | One screen of the notes it keeps between sessions, and every act on them. |
| `/open` | [file-open](./file-open.md) | Open a path in the OS handler, or reveal it in the file manager. |
| `/plan` | [plan](./plan.md) | Take write access away and review the plan before anything is written. |
| `/plans` | [plan](./plan.md) | The saved plans as a board of four lanes, and the screen that manages them. |
| `/review` | [code-review](./code-review.md) | Serve a diff as a review page and open it; `status` and `stop` drive it. |
| `/rewind` | [rewind](./rewind.md) | Pick an earlier prompt and restore the code, the conversation, or both. |
| `/sessions` | [session-bus](./session-bus.md) | Who is working in this repository, what each session holds, and the mail waiting on it. |
| `/team` | [team](./team.md) | The round: who is live, what each holds, and what waits on a signature; `join` and `leave` put you on it. |
| `/todos` | [todo](./todo.md) | The whole task list, scrollable, when the rail's one line is not enough. |
| `/watchers` | [job](./job.md) | List watchers, read their matches, and stop or clear them. |
| `/wechat` | [wechat](./wechat.md) | The bridge's control screen; `login` pairs an account, `start` answers it. |
| `/worktree` | [worktree](./worktree.md) | The worktrees screen, plus `enter`, `exit`, and `prune`. |

Flags (`--plan`, `--worktree`), subcommands (`/board sign`, `/worktree enter`), and the
keys each screen answers stay on the page that owns them, and a setting is in
[Configuration](../configuration.md). A packaged skill is not a command with its own row:
it runs as `/skill:<name>`, and the [skill index](../skills/README.md) lists them.

## Learn more

The one page not in the catalog is [`card`](./card.md), a single card's own verbs.
[Tutorials](../tutorials/README.md) walk the flows these extensions are used in, and
[Configuration](../configuration.md) has every key by section.
