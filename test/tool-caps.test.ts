/**
 * The shape of the tool surface: every bound is in the schema, every enum is a plain string
 * enum, and every description names only verbs the tool's own table publishes.
 *
 * Pi validates a call against the parameter schema before `execute`, so a bound written
 * there is refused by the host and reads in the definition the model gets every request;
 * a bound only the runtime holds is discovered by a failed call, which is a round trip the
 * model had no way to avoid.
 *
 * The trade is lopsided, which is why this table is the default answer: a published bound is a
 * few tokens in every request, while a refusal costs a whole turn — the context is re-sent — and
 * whatever the tool's error result carries with it (memory's result is both of its stores). So a
 * bound a caller can count belongs in the schema. Prose keeps only what a schema cannot state: a
 * value's shape, a number one field shares across two verbs, or a cap a project's config may move,
 * which publishes the widest and names the configured one. A number clamps; a string refuses, so a
 * caller's words are never shortened; a dropped item is counted, and only display text is elided.
 * `board` and `team` published `anyOf`/`const` unions until
 * #748, the form `lib/tool-schema.ts:1-33` documents as the one a provider that supports
 * neither cannot express.
 *
 * The walk is the *registered* surface, loaded through the fake runtime the way
 * `extension-load.test.ts` loads it: a schema exported but never wired into
 * `registerTool` is a schema the model never receives, and a hand list of schemas would
 * pass it. It is also the only name list — `naming.test.ts` takes its names from the same
 * walk and holds them to a reviewed snapshot — so a tool that is named and documented
 * cannot go missing here.
 */

import { describe, expect, test } from "bun:test";
import { LANES, MAX_WAITING } from "../lib/record/board/lane.ts";
import { MAX_BASE_LENGTH } from "../extensions/code-review/scope.ts";
import { MAX_GIT_OUTPUT, MAX_MESSAGE as GIT_MESSAGE, MAX_PATH as GIT_PATH, MAX_PATHS as GIT_PATHS, MAX_REF as GIT_REF } from "../extensions/git/tool.ts";
import { MAX_STEP_LENGTH } from "../extensions/plan/doc/projections.ts";
import { MAX_MEDIA_PATH, MAX_TEXT } from "../extensions/wechat/tools.ts";
import { MAX_PATH_LENGTH as OPEN_PATH } from "../extensions/file-open/schema.ts";
import { MAX_PATH_LENGTH as READ_PATH } from "../extensions/file-read/schema.ts";
import { MAX_QUERY_LENGTH } from "../extensions/web-access/search/schema.ts";
import { MAX_DEPENDS, MAX_NOTE, MAX_PATH, MAX_PATHS, MAX_PLAN, MAX_TITLE } from "../lib/record/board/card.ts";
import { MAX_CONTRACT } from "../lib/record/board/contract.ts";
import { HEADER_MAX_WIDTH } from "../extensions/question/schema.ts";
import { MESSAGE_FIELDS } from "../extensions/wechat/tools.ts";
import { MAX_ENTRY_CHARS } from "../extensions/memory/schema.ts";
import { MAX_KEY_CHARS } from "../extensions/memory/record.ts";
import { MAX_LABEL as JOB_LABEL, MAX_COMMAND, MAX_STDIN } from "../extensions/job/schema.ts";
import { MAX_WAIT_MS } from "../extensions/job/waiters.ts";
import {
	MAX_LABEL as WATCH_LABEL,
	MAX_EXCLUDE,
	MAX_ID as WATCH_ID,
	MAX_PATTERN,
	MAX_SOURCE,
} from "../extensions/job/watch/schema.ts";
import { MAX_LABEL } from "../lib/record/session/who.ts";
import {
	MAX_CURSOR,
	MAX_DISCARD,
	MAX_PATHS as MAX_SESSION_PATHS,
	MAX_REFERENCE,
	MIN_PATHS,
} from "../extensions/session-bus/protocol.ts";
import { MAX_CONTENT, MAX_PLAN_PATH } from "../lib/record/todo/item.ts";
import { type Verbs, verbsOf } from "../lib/record/workflow/actions.ts";
import { MAX_OBJECTIVE } from "../extensions/goal/schema.ts";
import { MAX_MESSAGE_TEXT } from "../lib/record/session/mail.ts";
import { MAX_BODY_CHARS } from "../extensions/web-access/fetch/config.ts";
import { MAX_HEADERS, MAX_HEADER_VALUE, MAX_URL_LENGTH } from "../extensions/web-access/fetch/schema.ts";
import { registeredTools, type SchemaNode } from "./helpers/registered.ts";

/** One schema node and where it sits, as `paths[items]` reads. */
type Walked = { at: string; node: SchemaNode };

/** Every node of `node`, keeping the path a failure can name. */
function nodes(node: SchemaNode, at = "", out: Walked[] = []): Walked[] {
	out.push({ at, node });
	for (const [key, child] of Object.entries(node.properties ?? {})) {
		nodes(child, at === "" ? key : `${at}.${key}`, out);
	}
	if (node.items !== undefined) nodes(node.items, `${at}[items]`, out);
	if (typeof node.additionalProperties === "object") nodes(node.additionalProperties, `${at}[value]`, out);
	for (const [name, child] of Object.entries(node.patternProperties ?? {})) {
		nodes(child, `${at}[${name}]`, out);
	}
	return out;
}

/** The backticked spans of a text: the words a model reads as a name it could type. */
function spans(text: string): string[] {
	return [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
}

/**
 * The verbs one field's description claims, from the clause heads it states them in.
 *
 * A description names the verbs that read its field one clause each — "`park`: what it waits on;
 * `resume`: the ruling" — so the head of a clause is the text before its first `:`. A clause with no
 * colon is prose about the same verb (`[]` removes every link) and claims nothing, and a lane is
 * dropped because "`advance` to `done`" names the verb and where it goes.
 */
function claimedVerbs(description: string, lanes: readonly string[]): string[] {
	return description
		.split(";")
		.flatMap((clause) => {
			const at = clause.indexOf(":");
			return at === -1 ? [] : spans(clause.slice(0, at));
		})
		.filter((span) => !lanes.includes(span));
}

/** The verbs whose `fields` row names each field, read from the tool's own table. */
function readersOf(verbs: Verbs<string>): Map<string, readonly string[]> {
	const readers = new Map<string, string[]>();
	for (const action of verbs.actions)
		for (const field of verbs.fields[action] ?? []) readers.set(field, [...(readers.get(field) ?? []), action]);
	return readers;
}

/** One bound a schema is expected to carry, and where the value comes from. */
interface Carried {
	tool: string;
	at: string;
	/**
	 * What a caller meets at this number, which is a different fact from the number itself.
	 *
	 * `published` is a bound the schema carries, so the host refuses it for free.
	 * `prose` is one a description can only state, because one number serves two verbs (`d00008`:
	 * a description that grows to say it is paid for by a deletion on that tool's own surface).
	 * `clip` is not a bound at all: nothing refuses, and display text is shortened or counted.
	 */
	class: CapClass;
	/** The keyword a `published` row's node carries. A `prose` or `clip` row publishes nothing. */
	bound?: "maxLength" | "maxItems" | "minItems" | "minProperties" | "maxProperties";
	value: number;
}

/** What a caller meets when they cross a number: refused for free, refused once, or shortened. */
type CapClass = "published" | "prose" | "clip";

/**
 * Every bound this package enforces, read from the constant that owns it.
 *
 * A raise in one of those constants now fails here rather than stranding the schema, which
 * is the half a hand-kept schema loses one field at a time.
 */
const CARRIED: readonly Carried[] = [
	// The object's own count, `at` empty: one message is exactly one of `text`, `image`, and `file`.
	{ tool: "send_wechat", at: "", bound: "minProperties", value: MESSAGE_FIELDS, class: "published" },
	{ tool: "send_wechat", at: "", bound: "maxProperties", value: MESSAGE_FIELDS, class: "published" },
	// The tab header's clip, published: a header past it is refused rather than shortened.
	{ tool: "question", at: "questions[items].header", bound: "maxLength", value: HEADER_MAX_WIDTH, class: "published" },
	{ tool: "card", at: "title", bound: "maxLength", value: MAX_TITLE, class: "published" },
	{ tool: "card", at: "note", bound: "maxLength", value: MAX_NOTE, class: "published" },
	{ tool: "card", at: "why", bound: "maxLength", value: MAX_WAITING, class: "published" },
	{ tool: "card", at: "path", bound: "maxLength", value: MAX_PLAN, class: "published" },
	{ tool: "card", at: "override", bound: "maxLength", value: MAX_CONTRACT, class: "published" },
	{ tool: "card", at: "landed", bound: "maxLength", value: 40, class: "published" },
	{ tool: "card", at: "goal", bound: "maxLength", value: MAX_CONTRACT, class: "published" },
	{ tool: "card", at: "acceptance", bound: "maxLength", value: MAX_CONTRACT, class: "published" },
	{ tool: "card", at: "scopeOut", bound: "maxLength", value: MAX_CONTRACT, class: "published" },
	{ tool: "card", at: "verify", bound: "maxLength", value: MAX_CONTRACT, class: "published" },
	{ tool: "card", at: "paths", bound: "maxItems", value: MAX_PATHS, class: "published" },
	{ tool: "card", at: "paths[items]", bound: "maxLength", value: MAX_PATH, class: "published" },
	{ tool: "card", at: "dependsOn", bound: "maxItems", value: MAX_DEPENDS, class: "published" },
	// One item's text on either half of a todo, and the objective the goal tool refuses past.
	{ tool: "todo", at: "todos[items].content", bound: "maxLength", value: MAX_CONTENT, class: "published" },
	{ tool: "todo", at: "todos[items].activeForm", bound: "maxLength", value: MAX_CONTENT, class: "published" },
	{ tool: "todo", at: "todos[items].planStep.path", bound: "maxLength", value: MAX_PLAN_PATH, class: "published" },
	{ tool: "goal", at: "objective", bound: "maxLength", value: MAX_OBJECTIVE, class: "published" },
	// A peer is addressed by a session's own name on both tools: the seat's hand, a card's hand, and
	// the holder a release names.
	{ tool: "card", at: "to", bound: "maxLength", value: MAX_LABEL, class: "published" },
	{ tool: "card", at: "from", bound: "maxLength", value: MAX_LABEL, class: "published" },
	{ tool: "session", at: "paths", bound: "minItems", value: MIN_PATHS, class: "published" },
	{ tool: "session", at: "paths", bound: "maxItems", value: MAX_SESSION_PATHS, class: "published" },
	{ tool: "session", at: "ids", bound: "maxItems", value: MAX_DISCARD, class: "published" },
	{ tool: "session", at: "text", bound: "maxLength", value: MAX_MESSAGE_TEXT, class: "published" },
	{ tool: "session", at: "to", bound: "maxLength", value: MAX_LABEL, class: "published" },
	{ tool: "job", at: "command", bound: "maxLength", value: MAX_COMMAND, class: "published" },
	{ tool: "job", at: "label", bound: "maxLength", value: JOB_LABEL, class: "published" },
	{ tool: "job", at: "input", bound: "maxLength", value: MAX_STDIN, class: "published" },
	{ tool: "watch", at: "path", bound: "maxLength", value: MAX_SOURCE, class: "published" },
	{ tool: "watch", at: "command", bound: "maxLength", value: MAX_SOURCE, class: "published" },
	{ tool: "watch", at: "pattern", bound: "maxLength", value: MAX_PATTERN, class: "published" },
	{ tool: "watch", at: "label", bound: "maxLength", value: WATCH_LABEL, class: "published" },
	{ tool: "watch", at: "exclude", bound: "maxItems", value: MAX_EXCLUDE, class: "published" },
	{ tool: "watch", at: "exclude[items]", bound: "maxLength", value: MAX_PATTERN, class: "published" },
	{ tool: "memory", at: "note", bound: "maxLength", value: MAX_ENTRY_CHARS, class: "published" },
	{ tool: "memory", at: "to", bound: "maxLength", value: MAX_ENTRY_CHARS, class: "published" },
	{ tool: "memory", at: "merged", bound: "maxLength", value: MAX_ENTRY_CHARS, class: "published" },
	{ tool: "memory", at: "key", bound: "maxLength", value: MAX_KEY_CHARS, class: "published" },
	// `web_fetch`'s three constants, and the body's installable ceiling: the enforced body cap is a
	// project's `fetch.maxBodyChars`, which no schema can state at registration, so the schema publishes
	// the widest body it can accept and the description names the configured one (#898).
	{ tool: "web_fetch", at: "url", bound: "maxLength", value: MAX_URL_LENGTH, class: "published" },
	{ tool: "web_fetch", at: "body", bound: "maxLength", value: MAX_BODY_CHARS, class: "published" },
	{ tool: "web_fetch", at: "headers", bound: "maxProperties", value: MAX_HEADERS, class: "published" },
	{ tool: "web_fetch", at: "headers[value]", bound: "maxLength", value: MAX_HEADER_VALUE, class: "published" },
	// The bounds the walk found with no row (#1351). Each number was already published, so the host
	// refused it for free and nothing was broken — what was missing was the record of which constant
	// owns it, which is the fact that stops the schema and the constant drifting apart.
	{ tool: "board", at: "title", bound: "maxLength", value: MAX_TITLE, class: "published" },
	{ tool: "board", at: "note", bound: "maxLength", value: MAX_NOTE, class: "published" },
	{ tool: "board", at: "paths[items]", bound: "maxLength", value: MAX_PATH, class: "published" },
	{ tool: "code_review", at: "from", bound: "maxLength", value: MAX_BASE_LENGTH, class: "published" },
	{ tool: "code_review", at: "to", bound: "maxLength", value: MAX_BASE_LENGTH, class: "published" },
	{ tool: "git", at: "ref", bound: "maxLength", value: GIT_REF, class: "published" },
	{ tool: "git", at: "other", bound: "maxLength", value: GIT_REF, class: "published" },
	{ tool: "git", at: "path", bound: "maxLength", value: GIT_PATH, class: "published" },
	// The write half's four bounds, each published so the host refuses it for free rather than the
	// builder answering after a turn: a path list, its items, the message, and the sha a write leases on.
	{ tool: "git", at: "paths", bound: "maxItems", value: GIT_PATHS, class: "published" },
	{ tool: "git", at: "paths[items]", bound: "maxLength", value: GIT_PATH, class: "published" },
	{ tool: "git", at: "message", bound: "maxLength", value: GIT_MESSAGE, class: "published" },
	{ tool: "git", at: "expected", bound: "maxLength", value: GIT_REF, class: "published" },
	{ tool: "open_path", at: "path", bound: "maxLength", value: OPEN_PATH, class: "published" },
	{ tool: "read_doc", at: "path", bound: "maxLength", value: READ_PATH, class: "published" },
	{ tool: "send_wechat", at: "text", bound: "maxLength", value: MAX_TEXT, class: "published" },
	{ tool: "send_wechat", at: "image", bound: "maxLength", value: MAX_MEDIA_PATH, class: "published" },
	{ tool: "send_wechat", at: "file", bound: "maxLength", value: MAX_MEDIA_PATH, class: "published" },
	{ tool: "session", at: "key", bound: "maxLength", value: MAX_REFERENCE, class: "published" },
	{ tool: "session", at: "replyTo", bound: "maxLength", value: MAX_REFERENCE, class: "published" },
	{ tool: "session", at: "about", bound: "maxLength", value: MAX_REFERENCE, class: "published" },
	{ tool: "session", at: "after", bound: "maxLength", value: MAX_CURSOR, class: "published" },
	{ tool: "session", at: "before", bound: "maxLength", value: MAX_CURSOR, class: "published" },
	// `withdraw` takes one message id, which is the alphabet a cursor is: the bound it publishes is the
	// cursor's own, read from the one constant that owns it.
	{ tool: "session", at: "id", bound: "maxLength", value: MAX_CURSOR, class: "published" },
	{ tool: "watch", at: "cwd", bound: "maxLength", value: MAX_SOURCE, class: "published" },
	{ tool: "watch", at: "id", bound: "maxLength", value: WATCH_ID, class: "published" },
	{ tool: "web_search", at: "query", bound: "maxLength", value: MAX_QUERY_LENGTH, class: "published" },
];

/**
 * The one cap a schema cannot state, and the sentence that carries it instead.
 *
 * `job.timeoutMs` is a ceiling for `wait` and a floor of 1 for `start`, so one number cannot be the
 * field's bound, and it stays in its own description naming its verb. `memory`'s note used to be the
 * second — `text` was the note `add` wrote and the selector `update` and `forget` name a stored note
 * by, and a capped selector makes a hand-written note past the cap unreachable by the one string that
 * matches it (`schema.ts`, `normalizeNoteSelector`). The role is split now: `add` writes `note`, which
 * carries the cap, and `text` selects.
 */
const PROSE_ONLY: readonly Carried[] = [{ tool: "job", at: "timeoutMs", value: MAX_WAIT_MS, class: "prose" }];

/**
 * The numbers that are not bounds: nothing refuses at them, so display text is shortened or counted.
 *
 * They live in their own list because they are facts about the other half of the same rule — a number
 * clamps, a string refuses, a display line elides — and a reader looking for "what happens at 20 000"
 * should not have to read the schema rows to find out.
 */
const CLIPPED: readonly Carried[] = [
	// `git`'s output is shortened at 20 000 with a marker, and a plan step at 200: display caps, so
	// nothing refuses at them — and neither number may appear as a published bound anywhere in its tool.
	{ tool: "git", at: "output", value: MAX_GIT_OUTPUT, class: "clip" },
	{ tool: "plan", at: "step", value: MAX_STEP_LENGTH, class: "clip" },
];

describe("the tool surface's schema", () => {
	test("no parameter schema publishes anyOf or const, the form a provider may not support", async () => {
		const offenders: string[] = [];
		for (const tool of await registeredTools()) {
			if (tool.parameters === undefined) continue;
			for (const { at, node } of nodes(tool.parameters)) {
				if (node.anyOf !== undefined) offenders.push(`${tool.name}${at === "" ? "" : `.${at}`}: anyOf`);
				if (node.const !== undefined) offenders.push(`${tool.name}${at === "" ? "" : `.${at}`}: const`);
			}
		}
		expect(offenders, "use StringEnum from lib/tool-schema.ts").toEqual([]);
	});

	test("every published maxLength is held by a row, and the row names the constant that owns it", async () => {
		// The other half of the table: the equality test below proves a row's number is its constant's,
		// and this walk proves no published bound exists without a row. A bound with no row is the
		// drift a hand-kept schema loses one field at a time, and the failure names the field rather
		// than the schema, because the edit belongs where the constant lives.
		const held = new Set(CARRIED.filter((row) => row.class === "published").map((row) => `${row.tool}.${row.at}`));
		const offenders: string[] = [];
		for (const tool of await registeredTools()) {
			if (tool.parameters === undefined) continue;
			for (const { at, node } of nodes(tool.parameters)) {
				if (node.maxLength === undefined) continue;
				if (held.has(`${tool.name}.${at}`)) continue;
				offenders.push(
					`${tool.name}.${at}: publishes maxLength ${node.maxLength} and CARRIED does not hold it — bind it to the constant that owns it, or say which class it is`,
				);
			}
		}
		expect(offenders, "a published bound is a row of its own").toEqual([]);
	});

	test("every carried bound is the constant that owns it", async () => {
		const offenders: string[] = [];
		for (const { tool, at, bound, value, class: kind } of CARRIED) {
			if (kind !== "published" || bound === undefined) continue;
			const registration = (await registeredTools()).find((candidate) => candidate.name === tool);
			const node = nodes(registration?.parameters ?? {}).find((walked) => walked.at === at)?.node;
			if (node === undefined) {
				offenders.push(`${tool}.${at}: no such parameter`);
				continue;
			}
			if (node[bound] !== value) offenders.push(`${tool}.${at}.${bound}: ${String(node[bound])}, expected ${value}`);
			// Said once, where it is enforced: a description that still spells the number is the
			// copy that drifts when the constant moves, and the schema already states it.
			if ((node.description ?? "").includes(`≤${value}`)) {
				offenders.push(`${tool}.${at}: the description restates the ${bound} the schema carries`);
			}
		}
		expect(offenders, "read the cap from the constant instead of writing the number").toEqual([]);
	});

	test("the one cap the schema cannot state is stated where it is read", async () => {
		const offenders: string[] = [];
		for (const { tool, at, value, class: kind } of PROSE_ONLY) {
			if (kind !== "prose") offenders.push(`${tool}.${at}: is not a prose row`);
			const registration = (await registeredTools()).find((candidate) => candidate.name === tool);
			const node = nodes(registration?.parameters ?? {}).find((walked) => walked.at === at)?.node;
			if (node === undefined) {
				offenders.push(`${tool}.${at}: no such parameter`);
				continue;
			}
			if (node.maxLength !== undefined) {
				offenders.push(`${tool}.${at}: carries maxLength ${node.maxLength}, so it is not prose-only`);
			}
			if (!(node.description ?? "").includes(String(value))) {
				offenders.push(`${tool}.${at}: its description does not state ${value}`);
			}
		}
		expect(offenders, "a prose-only cap names its number in the description").toEqual([]);
	});

	test("a clip row's number is published nowhere, so a clip cannot become a bound", async () => {
		// The invariant the class exists for: nothing refuses at a clip, so a schema that starts
		// publishing the same number turns display behaviour into a refusal without anyone deciding it.
		const offenders: string[] = [];
		for (const { tool, at, value, class: kind } of CLIPPED) {
			if (kind !== "clip") offenders.push(`${tool}.${at}: is not a clip row`);
			const registration = (await registeredTools()).find((candidate) => candidate.name === tool);
			for (const node of nodes(registration?.parameters ?? {})) {
				const bounds = [node.node.maxLength, node.node.maxItems];
				if (bounds.includes(value)) {
					offenders.push(`${tool}.${at}: ${value} is published at ${node.at}, so it refuses rather than clips`);
				}
			}
		}
		expect(offenders, "a clipped number is never a published bound").toEqual([]);
	});

	test("every field's description names the verbs that read it, and no other", async () => {
		// A description that names a verb the schema refuses costs a whole turn: the model sends the word,
		// validation rejects it before dispatch, and nothing says what the right one was. `move` and
		// `shelve` stood in this text for `advance` and `park` (#1411). The other direction is quieter and
		// just as wrong: a verb that reads the field and is never named hides the capability, which
		// `note` did with `sign`.
		const offenders: string[] = [];
		for (const tool of await registeredTools()) {
			const verbs = verbsOf(tool.name);
			if (verbs === undefined) continue;
			const readers = readersOf(verbs);
			for (const [field, node] of Object.entries(tool.parameters?.properties ?? {})) {
				// `action`'s description is `verbHelp`'s generated list, so its heads are the tool's verbs
				// rather than one field's readers; `prompt-budget.test.ts` holds that list to the table.
				if (field === "action") continue;
				const claimed = claimedVerbs(node.description ?? "", LANES);
				// A field that names no verb claims nothing: `id` is read by every verb and says only what
				// shape it takes.
				if (claimed.length === 0) continue;
				const expected = [...(readers.get(field) ?? [])].sort();
				if ([...new Set(claimed)].sort().join() !== expected.join()) {
					offenders.push(
						`${tool.name}.${field}: says ${claimed.join(", ")}; the table reads it with ${expected.join(", ") || "no verb"}`,
					);
				}
			}
		}
		expect(offenders, "a field's description names the verbs its `fields` row names").toEqual([]);
	});

	test("a guideline names only verbs, fields and lanes", async () => {
		// A guideline names a verb with no field to tie it to a table row, so the weaker question is the
		// only one askable: is this word a name the tool publishes at all? `move` stood in the workflow
		// bullet for `advance`, and a model that follows a bullet cannot know it is refused until it tries.
		const offenders: string[] = [];
		for (const tool of await registeredTools()) {
			const verbs = verbsOf(tool.name);
			if (verbs === undefined) continue;
			const known = new Set([...verbs.actions, ...readersOf(verbs).keys(), ...LANES]);
			for (const guideline of tool.promptGuidelines) {
				for (const span of spans(guideline)) {
					// A slash-form is a door (`/lead take`), a command a person types, not a name here.
					if (span.startsWith("/")) continue;
					for (const word of span.split(" "))
						if (!known.has(word)) offenders.push(`${tool.name}: \`${span}\` names "${word}"`);
				}
			}
		}
		expect(offenders, "a guideline names a verb, a field or a lane").toEqual([]);
	});

	test("both rules bite on a literal, so a green tree is not a rule that matches nothing", () => {
		// The walk above can only be trusted if its two rules answer: a repair that made both vacuous
		// would leave this suite green and the prompt free to lie again.
		expect(claimedVerbs("`move` to `done`: the merge the chain cannot name.", LANES)).toEqual(["move"]);
		expect(claimedVerbs("`advance` to `done`: the merge the chain cannot name.", LANES)).toEqual(["advance"]);
		expect(spans("`sign`, `present` and `hand`: a line")).toEqual(["sign", "present", "hand"]);
	});
});
