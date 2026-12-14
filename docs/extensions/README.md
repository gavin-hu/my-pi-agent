# Extensions

One page per extension, in the order the
[catalog](https://github.com/gavin-hu/my-pi-agent#what-you-get) lists them. The catalog's headings
name the package that ships each page, and [Packages](../packages/README.md) has the four. Every page
opens with what you can do with it, then how to try it, then one reference half — the
commands, the keys, the limits, and the settings worth changing.

- [`plan`](./plan.md) — read-only planning: investigate, save a plan, approve it before anything is written.
- [`subagent`](./subagent.md) — delegate a task to a specialist Pi process, alone or as a declared graph.
- [`todo`](./todo.md) — a persistent task list with a one-line widget.
- [`goal`](./goal.md) — a session objective kept in view and restated before each turn.
- [`question`](./question.md) — structured questions with labelled options, answered before the turn continues.
- [`job`](./job.md) — long-lived shell commands in the background, and watchers over the lines they write.
- [`pending`](./pending.md) — one notice for what the session owes the model: a count per source, and the command that expands it.
- [`capability`](./capability.md) — the model's tools first, and one question instead of a script.
- [`serve`](./serve.md) — the session's one loopback server, shared by every browser surface.
- [`git`](./git.md) — the repository as one surface: sixteen verbs, an isolated checkout, and the undo.
- [`context`](./context.md) — see where the context window goes, and compact from the report.
- [`memory`](./memory.md) — durable cross-session notes as human-editable markdown.
- [`web-access`](./web-access.md) — search the web and fetch a page as readable text.
- [`file-read`](./file-read.md) — extract text from a local PDF, DOCX, DOC, ODT, RTF, or XLSX.
- [`file-open`](./file-open.md) — open or reveal a file or directory in the OS-native app.
- [`bytefly`](./bytefly.md) — the visible layer: header, footer, transcript blocks, and the control center.
- [`team`](./team.md) — the round: who is here, what is on the board, and what it says to its peers.
- [`codebase`](./codebase.md) — the working directory as a page: the tree at `/browse`, a diff at `/review`, commented line by line.
- [`wechat`](./wechat.md) — bridge one WeChat conversation to the live session.

The template every page follows is
[`CONTRIBUTING.md`](https://github.com/gavin-hu/my-pi-agent/blob/main/CONTRIBUTING.md#writing-an-extension-page).

## Tools and commands

Every name this pack puts in front of you, by name. A **tool** is what the model calls;
a **command** is what you type. Each row links to the page that owns it, and Pi's own
built-in tools are not repeated here.

## Tools

| Tool | Extension | What it does |
|---|---|---|
| `card` | [team](./team.md) | The board and one card by its id — see [`card`](./card.md): list it, add a card, take it, contract it, present it, move it, close it. |
| `code_review` | [codebase](./codebase.md) | Serve a diff as a review page, read what the reviewer sent, and close it. |
| `git` | [git](./git.md) | Git without a shell: the ten readers and the six writers, admitted by the session's mode. |
| `goal` | [goal](./goal.md) | The session's one objective, kept in view and restated before each turn. |
| `job` | [job](./job.md) | Start a long shell command, then read its log, wait on it, or kill it. |
| `memory` | [memory](./memory.md) | Durable notes for later sessions, as markdown you can edit. |
| `open_path` | [file-open](./file-open.md) | Open or reveal a file or directory in the OS application that owns it. |
| `plan` | [plan](./plan.md) | Read-only planning: investigate, save a plan, wait for approval before writing. |
| `question` | [question](./question.md) | Ask you a question with labelled options and wait for the answer. |
| `read_doc` | [file-read](./file-read.md) | Extract text from a local PDF, DOCX, DOC, ODT, RTF, or XLSX. |
| `send_wechat` | [wechat](./wechat.md) | Send a text, an image, or a file to the WeChat account owner. |
| `subagent` | [subagent](./subagent.md) | Delegate a task to a specialist Pi process: one run, or a declared graph of steps. |
| `team` | [team](./team.md) | Who is here, the mail between sessions, the claims a session takes, and its own standing. |
| `todo` | [todo](./todo.md) | The task list, with one item in progress at a time. |
| `watch` | [job](./job.md) | Tail a file or a command and match each new line against patterns. |
| `web_fetch` | [web-access](./web-access.md) | Fetch a URL as readable text, with paging and passage finding. |
| `web_search` | [web-access](./web-access.md) | Search the web and return an answer or a list of results. |
| `worktree` | [git](./git.md) | An isolated git worktree on its own branch, for one task. |

## Commands

| Command | Extension | What it does |
|---|---|---|
| `/board` | [team](./team.md) | Print the board, serve its page, and give a card either signature. |
| `/lead` | [team](./team.md) | Report the seat; `/lead take` takes or renews it, `/lead drop` gives it back. |
| `/next` | [team](./team.md) | Start a fresh session once nothing of yours is open; `/new` starts one without the check. |
| `/browse` | [codebase](./codebase.md) | Serve the working directory as a loopback page and open it. |
| `/bytefly` | [bytefly](./bytefly.md) | The control center: extensions, settings, skills, and update. |
| `/capability` | [capability](./capability.md) | Print what this session can do; `on`, `off` and `snippets` move the gate. |
| `/context` | [context](./context.md) | Show what the context window holds, and compact from the report. |
| `/goal` | [goal](./goal.md) | Set, finish, or clear the session objective. |
| `/jobs` | [job](./job.md) | One screen of running jobs and recent ones, with their logs. |
| `/memory` | [memory](./memory.md) | One screen of the notes it keeps between sessions, and every act on them. |
| `/open` | [file-open](./file-open.md) | Open a path in the OS handler, or reveal it in the file manager. |
| `/plan` | [plan](./plan.md) | Take write access away and review the plan before anything is written. |
| `/plans` | [plan](./plan.md) | The saved plans as a board of four lanes, and the screen that manages them. |
| `/review` | [codebase](./codebase.md) | Serve a diff as a review page and open it; `status` and `stop` drive it. |
| `/rewind` | [git](./git.md) | Pick an earlier prompt and restore the code, the conversation, or both. |
| `/mails` | [team](./team.md) | Who is working in this repository, what each session holds, and the mail waiting on it. |
| `/team` | [team](./team.md) | The round: who is live, what each holds, and what waits on a signature; `join` and `leave` put you on it. |
| `/todos` | [todo](./todo.md) | The whole task list, scrollable, when the rail's one line is not enough. |
| `/watchers` | [job](./job.md) | List watchers, read their matches, and stop or clear them. |
| `/wechat` | [wechat](./wechat.md) | The bridge's control screen; `login` pairs an account, `start` answers it. |
| `/worktree` | [git](./git.md) | The worktrees screen, plus `enter`, `exit`, and `prune`. |

Flags (`--plan`, `--worktree`), subcommands (`/board sign`, `/worktree enter`), and the
keys each screen answers stay on the page that owns them, and a setting is in
[Configuration](../configuration.md). A packaged skill is not a command with its own row:
it runs as `/skill:<name>`, and the [skill index](../skills/README.md) lists them. The front
door's catalog repeats no name — a row there is its page's summary — so a new command is a
row here and a section on its page, never a new cell on the entry README.

## Learn more

The one page not in the catalog is [`card`](./card.md), a single card's own verbs.
[Tutorials](../tutorials/README.md) walk the flows these extensions are used in, and
[Configuration](../configuration.md) has every key by section.
