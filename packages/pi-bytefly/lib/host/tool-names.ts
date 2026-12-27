/**
 * Names that more than one extension must agree on.
 *
 * Tool names are otherwise owned by the extension that registers the tool, and
 * no extension imports another's modules (see this directory's README). When an
 * orchestrating tool calls another extension's tool through `ctx.executeTool`,
 * reads another extension's registered parameter schema, lists the name in a
 * read-only policy, or passes it on a child's `--tools` allowlist, the shared
 * name lives here so a rename breaks the build on both sides instead of silently
 * disabling the integration.
 */

/** The `todo` tool, called by plan to seed the approved plan's steps. */
export const TODO_TOOL = "todo";

/** The `goal` tool, allowlisted as a reader by plan and rewind. */
export const GOAL_TOOL = "goal";

/**
 * The `plan` tool. `plan` registers it and `goal` offers the same phase to the user,
 * so the name is shared: the request channel and the registration probe both look
 * it up. Its actions are the planning verbs, so one name replaces the five tools
 * that used to spell them.
 */
export const PLAN_TOOL = "plan";

/** The `subagent` tool, which plan mode pins to read-only delegation. */
export const SUBAGENT_TOOL = "subagent";

/**
 * The `question` tool. The `question` extension registers it, and the `plan` and
 * `rewind` read-only policies list it, so all three must agree.
 */
export const QUESTION_TOOL = "question";

/**
 * The `project` tool: confirmed project-readiness activations (git initialization or baseline
 * commit, and the project check command recorded in `team.land.gate`).
 */
export const PROJECT_TOOL = "project";

/**
 * The `team` tool. The round's own surface: who is here, the mail between sessions, the claims a card
 * takes and the seat that signs. It was `session` (the bus's) and the `/team` entry's sentences until
 * #1607 made the three one extension.
 */
export const TEAM_TOOL = "team";

/**
 * Parameter on the `subagent` tool that forces every spawned agent to a
 * read-only tool set. Plan mode sets it on every call while planning, and
 * refuses a `subagent` whose schema does not declare it. The board's write gate
 * pins it the same way while the session holds no card in `execute`.
 */
export const SUBAGENT_READ_ONLY_PARAM = "readOnly";

/**
 * The `write` tool. Plan mode hides it, and the board's write gate refuses it by the
 * lane of the card the session holds — two guards, one name, so a rename cannot leave
 * one of them judging a tool that no longer exists.
 */
export const WRITE_TOOL = "write";

/** The `edit` tool, judged by both the same way as {@link WRITE_TOOL}. */
export const EDIT_TOOL = "edit";

/**
 * The `bash` tool. Plan mode keeps it only so read-only git stays possible, and
 * `lib/host/git/read-command.ts` is the one body that decides — so the name is here rather
 * than spelled once per guard.
 */
export const BASH_TOOL = "bash";

/**
 * The `read` tool, which pi registers and every session offers.
 *
 * Named here because a refusal names it: the capability gate's advice is composed from the tools a
 * session actually holds, and this is the one that is always in the set.
 */
export const READ_TOOL = "read";

/**
 * The `grep` tool, a pi builtin that is offered only when the session's `defaultTools` names it.
 *
 * Not registered, not wrapped: the gate only ever *names* it, and only when `pi.getAllTools()` says
 * the session has it, so the name in a refusal is a fact about the call rather than a promise about
 * the pack.
 */
export const GREP_TOOL = "grep";

/** The `find` tool, offered with {@link GREP_TOOL} and named by the same composed sentence. */
export const FIND_TOOL = "find";

/** The `ls` tool, offered with {@link GREP_TOOL} and named by the same composed sentence. */
export const LS_TOOL = "ls";

/**
 * The `powershell` tool, which only Windows has. Its commands are not judged — a shell grammar is a
 * table, and this pack's is POSIX — but its *results* are read, so a
 * failure names the install line there as it does here.
 */
export const POWERSHELL_TOOL = "powershell";

/**
 * The host's deferred-tool loader. The extension that registers a deferred tool activates it at
 * `session_start`; the name lives here because every such extension must agree on it, and the
 * helper falls back to the deferred tools themselves on a host that does not ship it.
 */
export const TOOL_SEARCH_TOOL = "tool_search";

/**
 * The `git` tool. The `git` extension registers it, `lib/host/policy.ts` classifies it per verb, and two
 * policies admit it — the round's envelope beside `team` and `card`, and plan mode, which admits the ten
 * readers only — so the name lives here rather than in the extension alone.
 *
 * The verbs are not here: they are `GIT_VERBS` in `lib/record/workflow/actions.ts`, beside the board's two
 * tables, because the prompts, the effect table, plan mode's judge and the round's gate all read them.
 */
export const GIT_TOOL = "git";

/**
 * The `job` tool. It runs a background command, so the board's write gate judges it by the action a
 * call names — the gate names tools rather than importing another extension's verb table, so the
 * name lives here and the actions are the gate's own record.
 */
export const JOB_TOOL = "job";

/**
 * The `card` tool: the collection and one card by id.
 *
 * One noun since #1607: the `board` tool's four verbs folded into it, because the old split was by
 * "did you type an id" and that is mechanical rather than a difference a model has to learn.
 */
export const CARD_TOOL = "card";

/**
 * The three tools the round offers, as a fact about the build rather than about a session.
 *
 * `card` and `team` are registered inactive and reconciled with membership at every run boundary
 * (#1869): a loaded-bus non-member has neither, a member has both, and a bus-less solo board keeps
 * `card` alone. `git` is the base's own and stays active. This list is what a page must name and what
 * a proof reads when it asks whether the documentation covers the round.
 */
export const ROUND_TOOLS: readonly string[] = [TEAM_TOOL, CARD_TOOL, GIT_TOOL];

/**
 * The `read_doc` tool. `file-read` registers it, and the plan, rewind, and
 * subagent reader lists carry the name, so the document reader is one reader
 * everywhere instead of three spellings.
 */
export const READ_DOC_TOOL = "read_doc";

/**
 * The `web_search` tool. `web-access` registers it and plan's reader list carries the name,
 * so a rename cannot silently drop the web reader. A read-only subagent child is never
 * granted it — nothing on its allowlist reaches the network — so it is not listed there.
 */
export const WEB_SEARCH_TOOL = "web_search";

/**
 * The `web_fetch` tool, shared the same way as {@link WEB_SEARCH_TOOL}.
 */
export const WEB_FETCH_TOOL = "web_fetch";

/**
 * The `memory` tool: a durable note the human reads later, so plan mode asks before one is written.
 * `lib/host/policy.ts` classifies it and plan mode's record names it, so the spelling is here.
 */
export const MEMORY_TOOL = "memory";

/**
 * The `open_path` tool, which opens a file in the human's editor: `session` class with the plan file,
 * and the one ask plan mode's record lifts to `allow`.
 */
export const OPEN_PATH_TOOL = "open_path";

/**
 * The `code_review` tool. Its `new` and `run` verbs start a review command in a worktree, so plan mode
 * refuses it by name — the class it lands in is the board's, and a class cannot tell that apart.
 */
export const CODE_REVIEW_TOOL = "code_review";

/**
 * The `send_wechat` tool: the one call that reaches a device the session does not own, so its class is
 * `remote` and no mode that refuses the tree grants it.
 */
export const SEND_WECHAT_TOOL = "send_wechat";

/**
 * The `worktree` tool. It moves the checkout, which is the `tree` class, and it is classified with the
 * writers rather than with the readers.
 */
export const WORKTREE_TOOL = "worktree";

/**
 * The tools whose payload is text the model chose, sent to a third party: a request body
 * and a query string. A read-only delegation may grant none of them, and
 * `extensions/subagent/gates.test.ts` asks the read-only allowlist for every name here —
 * so the day `web-access` grows a third tool, this list is where the gate is told, in the
 * same commit that registers it, rather than a sentence in the test remembering to.
 */
export const EGRESS_TOOLS = [WEB_FETCH_TOOL, WEB_SEARCH_TOOL] as const;
