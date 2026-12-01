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

/**
 * The `team` tool: the lead's half of the board. `team` registers it, and a session
 * holding the seat lists it by name — a rename that missed the list would take
 * dispatch away from the one mode built to dispatch.
 */
export const TEAM_TOOL = "team";

/** The `subagent` tool, which plan mode pins to read-only delegation. */
export const SUBAGENT_TOOL = "subagent";

/**
 * The `question` tool. The `question` extension registers it, and the `plan` and
 * `rewind` read-only policies list it, so all three must agree.
 */
export const QUESTION_TOOL = "question";

/**
 * The `session` tool. `session-bus` registers it, and `team` calls it through
 * `ctx.executeTool` to send a handoff, so a rename breaks both sides.
 */
export const SESSION_TOOL = "session";

/**
 * The `run_doctor` tool. `bytefly` registers it, and a session holding the board's
 * seat lists it by name, so the reader that says which prerequisite is missing is
 * part of the round rather than a tool the seat has to leave for.
 */
export const RUN_DOCTOR_TOOL = "run_doctor";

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
 * `lib/git/read-command.ts` is the one body that decides — so the name is here rather
 * than spelled once per guard.
 */
export const BASH_TOOL = "bash";

/**
 * The seat's read-only `git` tool. `board` registers it, `lib/policy.ts` classifies it, and the
 * seat's `MODE_TOOLS` activates it, so the name lives here rather than in the extension alone.
 */
export const GIT_TOOL = "git";

/**
 * The read-only verbs the `git` tool may run. The schema (`extensions/board/tools.ts`) and the
 * argv builder (`lib/git/read.ts`) both read this one list, so a verb cannot be declared in one
 * place and built in another.
 */
export const GIT_VERBS = [
	"show",
	"log",
	"diff",
	"blame",
	"status",
	"ls-tree",
	"cat-file",
	"rev-parse",
	"merge-base",
	"describe",
] as const;

/**
 * The `job` tool. It runs a background command, so the board's write gate judges it by the action a
 * call names — the gate names tools rather than importing another extension's verb table, so the
 * name lives here and the actions are the gate's own record.
 */
export const JOB_TOOL = "job";

/** The `watch` tool, judged as {@link JOB_TOOL} is: its `add` starts a command to tail. */
export const WATCH_TOOL = "watch";

/**
 * The `board` tool: the shared feature list, read as a collection. Plan mode keeps it active because
 * its `read` verb reads the repository's cards, so the name is shared while the write verbs stay the
 * board's to refuse.
 */
export const BOARD_TOOL = "board";

/**
 * The `card` tool: one card, by the id every one of its verbs names.
 *
 * A second name rather than a second half of {@link BOARD_TOOL}, because the two answer two questions —
 * "what is on the board" and "what is this card" — and an id is the difference a model can see. Plan
 * mode keeps it active for `show` alone, as it does the board for `read`.
 */
export const CARD_TOOL = "card";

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

/** The `web_fetch` tool, shared the same way as {@link WEB_SEARCH_TOOL}. */
export const WEB_FETCH_TOOL = "web_fetch";

/**
 * The tools whose payload is text the model chose, sent to a third party: a request body
 * and a query string. A read-only delegation may grant none of them, and
 * `extensions/subagent/gates.test.ts` asks the read-only allowlist for every name here —
 * so the day `web-access` grows a third tool, this list is where the gate is told, in the
 * same commit that registers it, rather than a sentence in the test remembering to.
 */
export const EGRESS_TOOLS = [WEB_FETCH_TOOL, WEB_SEARCH_TOOL] as const;
