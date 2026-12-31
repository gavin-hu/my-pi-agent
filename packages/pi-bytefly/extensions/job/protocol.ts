/**
 * The wire between a session and its store's daemon: newline-delimited JSON, one version, and
 * refusals as data.
 *
 * A request carries the op and a `seq` the reply quotes back, so one socket multiplexes every
 * call a client has in flight. The pushes are events rather than replies — a `replay` when a
 * client subscribes, a `row` to every subscriber when a job ends, and an `outcome` to the one
 * session that job is addressed to — because they are not answers to anything and a client that
 * reconnects needs the state, not a call's result.
 *
 * Decoding never throws. A line that is not JSON, a version this build does not speak, an op it
 * does not know, or a field of the wrong shape all come back as a sentence a peer can print and
 * a caller can carry to the model, which is what "refused" means at this boundary.
 */

import { JOB_STATUSES, KILL_SIGNALS, type JobRecord, type JobStatus, type KillSignal } from "./types.ts";

/**
 * The one protocol version this build speaks; a peer on another is refused, never guessed at.
 *
 * Version 2 moved what the pushes mean: a `replay` carries only the rows addressed to the
 * subscribing session, a `row` is any subscriber's cache update, and an `outcome` is the one
 * addressed delivery. Version 3 trimmed the row's legacy fields and validates every event row's
 * shape instead of casting it. A peer on another version is replaced rather than spoken to.
 */
export const PROTOCOL_VERSION = 3;

/**
 * How a launcher names one store to the daemon it starts.
 *
 * The program takes the store as its argument when one is given, and this variable otherwise, so a
 * launcher can spawn it with the store in the environment and nothing on the command line.
 */
export const STORE_ENV = "PI_JOB_STORE";

/**
 * How a launcher hands a daemon the bounds the `job` section owns.
 *
 * The daemon runs outside the session that spawned it, so it cannot read `bytefly.json`; the
 * launcher sends the subset that shapes the store and the daemon's life as JSON. A field the
 * daemon cannot read keeps its own fallback rather than refusing the start.
 */
export const LIMITS_ENV = "PI_JOB_LIMITS";

/** Every request a client may send. */
export const JOB_OPS = [
	"start",
	"list",
	"status",
	"logs",
	"send",
	"kill",
	"clear",
	"markReported",
	"claim",
	"subscribe",
] as const;

/**
 * A session's request, correlated by `seq`.
 *
 * `subscribe` is the lease: it names the session the connection acts for and asks for a replay.
 * Nothing else carries a session id, because the daemon already knows whose socket it is answering.
 */
export type JobRequest =
	| {
			v: typeof PROTOCOL_VERSION;
			seq: number;
			op: "start";
			command: string;
			cwd?: string;
			label?: string;
			wake?: boolean;
			detached?: boolean;
			stdin?: boolean;
			timeoutMs?: number;
	  }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "list" }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "status"; id: string }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "logs"; id: string; lines?: number }
	| {
			v: typeof PROTOCOL_VERSION;
			seq: number;
			op: "send";
			id: string;
			input?: string;
			newline?: boolean;
			eof?: boolean;
	  }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "kill"; id: string; signal?: KillSignal }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "clear"; id?: string; all?: boolean }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "markReported"; ids: string[] }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "claim"; id: string }
	| { v: typeof PROTOCOL_VERSION; seq: number; op: "subscribe"; sessionId: string };

/** An answer to one request: a result the client's op reads, or the sentence saying why not. */
export type JobReply =
	| { v: typeof PROTOCOL_VERSION; seq: number; ok: true; result?: unknown }
	| { v: typeof PROTOCOL_VERSION; seq: number; ok: false; refusal: string };

/**
 * A push the client did not ask for: the state on subscribe, one job's ending as a row every
 * subscriber may cache, and the outcome only the addressed session may deliver.
 */
export type JobEvent =
	| { v: typeof PROTOCOL_VERSION; event: "replay"; jobs: JobRecord[] }
	| { v: typeof PROTOCOL_VERSION; event: "row"; job: JobRecord }
	| { v: typeof PROTOCOL_VERSION; event: "outcome"; job: JobRecord };

export type JobFrame = JobRequest | JobReply | JobEvent;

/** A line this build does not accept, and what a peer can still make of it. */
export interface FrameRefusal {
	kind: "refusal";
	/** The sentence saying why, worded so a caller can print it or carry it to the model. */
	refusal: string;
	/** The seq the frame named, when it named a usable one, so the caller can settle that call. */
	seq: number | undefined;
	/**
	 * True for the handshake alone: the frame's `v` is not one this build speaks, so nothing after
	 * it can be read, and a connection that got one closes.
	 */
	fatal: boolean;
}

/** What one line decoded to: a frame this build understands, or the sentence saying why not. */
export type DecodedFrame =
	| { kind: "request"; request: JobRequest }
	| { kind: "reply"; reply: JobReply }
	| { kind: "event"; event: JobEvent }
	| FrameRefusal;

/** One frame as a line a socket can carry. */
export function encodeFrame(frame: JobFrame): string {
	return `${JSON.stringify(frame)}\n`;
}

const refusalFrame = (refusal: string, seq?: number, fatal = false): FrameRefusal => ({
	kind: "refusal",
	refusal,
	seq,
	fatal,
});

/** Refuse one request, naming the seq it asked under. */
const refusalAt =
	(seq: number) =>
	(refusal: string): FrameRefusal =>
		refusalFrame(refusal, seq);
const isText = (value: unknown): value is string => typeof value === "string";
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
const isPositiveCount = (value: unknown): value is number =>
	typeof value === "number" && Number.isInteger(value) && value > 0;
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isNullableNumber = (value: unknown): value is number | null => value === null || isFiniteNumber(value);
const isNullableText = (value: unknown): value is string | null => value === null || isText(value);
const isStatus = (value: unknown): value is JobStatus => JOB_STATUSES.some((status) => status === value);

/** Every field of a wire row, checked as the boundary parses it. */
const JOB_RECORD_CHECKS: { [K in keyof JobRecord]: (value: unknown) => boolean } = {
	id: isText,
	label: isText,
	command: isText,
	cwd: isText,
	pid: isNullableNumber,
	status: isStatus,
	exitCode: isNullableNumber,
	signal: isNullableText,
	startedAt: isFiniteNumber,
	finishedAt: isNullableNumber,
	logPath: isText,
	detached: isFlag,
	wake: isFlag,
	stdin: isFlag,
	sessionId: isText,
	seen: isFlag,
	held: isFlag,
	lastLine: isText,
};
const isSeq = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
/** `signal` read as one of the three the tool surface offers, or undefined for anything else. */
const asKillSignal = (value: unknown): KillSignal | undefined => KILL_SIGNALS.find((signal) => signal === value);
const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** One optional field's answer: not there, there in the right shape, or there in the wrong one. */
type Field<T> = { state: "absent" } | { state: "ok"; value: T } | { state: "bad" };

function fieldOf<T>(frame: Record<string, unknown>, key: string, check: (value: unknown) => value is T): Field<T> {
	const value = frame[key];
	if (value === undefined) return { state: "absent" };
	return check(value) ? { state: "ok", value } : { state: "bad" };
}

/** A field's value once its caller has refused the `bad` state. */
function valueOf<T>(field: Field<T>): T | undefined {
	return field.state === "ok" ? field.value : undefined;
}

/** The sentence naming an optional field the frame got wrong, or undefined when it is usable. */
function badField<T>(name: string, field: Field<T>, expected: string): string | undefined {
	return field.state === "bad" ? `${name} must be ${expected}` : undefined;
}

/** The tail of every version refusal, so a client can read one back as the handshake's answer. */
const VERSION_TAIL = `this build speaks protocol version ${PROTOCOL_VERSION}`;

/** What a peer on another version is told, naming the one it spoke and the one this build does. */
function versionRefusal(seen: string): string {
	return `got ${seen}; ${VERSION_TAIL}`;
}

/**
 * Whether a refusal is that handshake complaint rather than one a later try could satisfy.
 *
 * A daemon on another protocol answers `subscribe` with this sentence and nothing else, so the
 * client needs it as a fact rather than as a string it parses: a mismatch is the one refusal whose fix
 * is to replace the daemon, never to retry it.
 */
export function isVersionRefusal(refusal: string): boolean {
	return refusal.startsWith("got ") && refusal.endsWith(VERSION_TAIL);
}

/** `{"v":1,"seq":2,"op":"status","id":"j1"}` and its siblings. */
function parseRequest(frame: Record<string, unknown>, seq: number): DecodedFrame {
	const refuse = refusalAt(seq);
	switch (frame.op) {
		case "start": {
			const command = frame.command;
			if (!isText(command) || command.trim() === "") return refuse("start needs a command");
			const cwd = fieldOf(frame, "cwd", isText);
			const label = fieldOf(frame, "label", isText);
			const wake = fieldOf(frame, "wake", isFlag);
			const detached = fieldOf(frame, "detached", isFlag);
			const stdin = fieldOf(frame, "stdin", isFlag);
			const timeoutMs = fieldOf(frame, "timeoutMs", isPositiveCount);
			const wrong =
				badField("start's cwd", cwd, "a string") ??
				badField("start's label", label, "a string") ??
				badField("start's wake", wake, "a boolean") ??
				badField("start's detached", detached, "a boolean") ??
				badField("start's stdin", stdin, "a boolean") ??
				badField("start's timeoutMs", timeoutMs, "a positive integer");
			if (wrong !== undefined) return refuse(wrong);
			return {
				kind: "request",
				request: {
					v: PROTOCOL_VERSION,
					seq,
					op: "start",
					command,
					cwd: valueOf(cwd),
					label: valueOf(label),
					wake: valueOf(wake),
					detached: valueOf(detached),
					stdin: valueOf(stdin),
					timeoutMs: valueOf(timeoutMs),
				},
			};
		}
		case "list":
			return { kind: "request", request: { v: PROTOCOL_VERSION, seq, op: "list" } };
		case "status":
			if (!isText(frame.id) || frame.id === "") return refuse("status needs a job id");
			return { kind: "request", request: { v: PROTOCOL_VERSION, seq, op: "status", id: frame.id } };
		case "logs": {
			if (!isText(frame.id) || frame.id === "") return refuse("logs needs a job id");
			const lines = fieldOf(frame, "lines", isPositiveCount);
			const wrong = badField("logs' lines", lines, "a positive integer");
			if (wrong !== undefined) return refuse(wrong);
			return {
				kind: "request",
				request: { v: PROTOCOL_VERSION, seq, op: "logs", id: frame.id, lines: valueOf(lines) },
			};
		}
		case "send": {
			if (!isText(frame.id) || frame.id === "") return refuse("send needs a job id");
			const input = fieldOf(frame, "input", isText);
			const newline = fieldOf(frame, "newline", isFlag);
			const eof = fieldOf(frame, "eof", isFlag);
			const wrong =
				badField("send's input", input, "a string") ??
				badField("send's newline", newline, "a boolean") ??
				badField("send's eof", eof, "a boolean");
			if (wrong !== undefined) return refuse(wrong);
			return {
				kind: "request",
				request: {
					v: PROTOCOL_VERSION,
					seq,
					op: "send",
					id: frame.id,
					input: valueOf(input),
					newline: valueOf(newline),
					eof: valueOf(eof),
				},
			};
		}
		case "kill": {
			if (!isText(frame.id) || frame.id === "") return refuse("kill needs a job id");
			const signal = asKillSignal(frame.signal);
			if (frame.signal !== undefined && signal === undefined) {
				return refuse("kill's signal must be SIGTERM, SIGKILL or SIGINT");
			}
			return {
				kind: "request",
				request: { v: PROTOCOL_VERSION, seq, op: "kill", id: frame.id, signal },
			};
		}
		case "clear": {
			const id = fieldOf(frame, "id", isText);
			const all = fieldOf(frame, "all", isFlag);
			const wrong = badField("clear's id", id, "a string") ?? badField("clear's all", all, "a boolean");
			if (wrong !== undefined) return refuse(wrong);
			return {
				kind: "request",
				request: { v: PROTOCOL_VERSION, seq, op: "clear", id: valueOf(id), all: valueOf(all) },
			};
		}
		case "markReported": {
			const ids = frame.ids;
			if (!Array.isArray(ids) || !ids.every(isText)) return refuse("markReported needs a list of job ids");
			return { kind: "request", request: { v: PROTOCOL_VERSION, seq, op: "markReported", ids } };
		}
		case "claim": {
			if (!isText(frame.id) || frame.id === "") return refuse("claim needs a job id");
			return { kind: "request", request: { v: PROTOCOL_VERSION, seq, op: "claim", id: frame.id } };
		}
		case "subscribe":
			if (!isText(frame.sessionId) || frame.sessionId === "") return refuse("subscribe needs a session id");
			return {
				kind: "request",
				request: { v: PROTOCOL_VERSION, seq, op: "subscribe", sessionId: frame.sessionId },
			};
		default:
			return refuse(`unknown op ${JSON.stringify(frame.op)}; expected one of ${JOB_OPS.join(", ")}`);
	}
}

/**
 * A daemon's answer.
 *
 * `result` stays `unknown` on purpose: it is the one place a request's shape is not known from the
 * frame alone, so the client's own op narrows it. The two events are typed, because a push is not
 * correlated with anything and nothing else can tell the client what it carries.
 */
function parseReply(frame: Record<string, unknown>, seq: number): DecodedFrame {
	if (frame.ok === true) {
		return { kind: "reply", reply: { v: PROTOCOL_VERSION, seq, ok: true, result: frame.result } };
	}
	if (!isText(frame.refusal) || frame.refusal === "") return refusalFrame("a refused reply needs a sentence", seq);
	return { kind: "reply", reply: { v: PROTOCOL_VERSION, seq, ok: false, refusal: frame.refusal } };
}

/** One wire row, or undefined when any field is missing or the wrong shape. */
function parseJobRecord(value: unknown): JobRecord | undefined {
	if (!isObject(value)) return undefined;
	for (const [key, check] of Object.entries(JOB_RECORD_CHECKS)) {
		if (!check(value[key])) return undefined;
	}
	return value as unknown as JobRecord;
}

/**
 * A push: a replay of what this session is owed, an ending's row for any subscriber, or one
 * outcome addressed to this session. Every row is validated field by field; a malformed one is a
 * refusal, never a cached row the surfaces would draw.
 */
function parseEvent(frame: Record<string, unknown>): DecodedFrame {
	if (frame.event === "replay") {
		if (!Array.isArray(frame.jobs)) return refusalFrame("a replay needs a list of jobs");
		const jobs: JobRecord[] = [];
		for (const candidate of frame.jobs) {
			const job = parseJobRecord(candidate);
			if (job === undefined) return refusalFrame("a replay carries an invalid job row");
			jobs.push(job);
		}
		return { kind: "event", event: { v: PROTOCOL_VERSION, event: "replay", jobs } };
	}
	if (frame.event === "row") {
		const job = parseJobRecord(frame.job);
		if (job === undefined) return refusalFrame("a row event needs a valid job");
		return { kind: "event", event: { v: PROTOCOL_VERSION, event: "row", job } };
	}
	if (frame.event === "outcome") {
		const job = parseJobRecord(frame.job);
		if (job === undefined) return refusalFrame("an outcome event needs a valid job");
		return { kind: "event", event: { v: PROTOCOL_VERSION, event: "outcome", job } };
	}
	return refusalFrame(`unknown event ${JSON.stringify(frame.event)}; expected replay, row or outcome`);
}

/** The seq a frame named, when it named one this build can quote back. */
function usableSeq(frame: Record<string, unknown>): number | undefined {
	return isSeq(frame.seq) ? frame.seq : undefined;
}

/** One line as a frame, or the sentence saying why it is not one. Never throws. */
export function decodeFrame(line: string): DecodedFrame {
	const text = line.trim();
	if (text === "") return refusalFrame("an empty frame");
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return refusalFrame(`not a JSON frame: ${reason}`);
	}
	if (!isObject(parsed)) return refusalFrame("a frame must be a JSON object");
	if (parsed.v !== PROTOCOL_VERSION) {
		const seen = typeof parsed.v === "number" ? `version ${parsed.v}` : "no version";
		return refusalFrame(versionRefusal(seen), usableSeq(parsed), true);
	}
	if (typeof parsed.op === "string") {
		if (!isSeq(parsed.seq)) return refusalFrame("a request needs a non-negative integer seq");
		return parseRequest(parsed, parsed.seq);
	}
	if (typeof parsed.event === "string") return parseEvent(parsed);
	if (typeof parsed.ok === "boolean") {
		if (!isSeq(parsed.seq)) return refusalFrame("a reply needs a non-negative integer seq");
		return parseReply(parsed, parsed.seq);
	}
	return refusalFrame("a frame needs an op, an event, or an ok", usableSeq(parsed));
}

/** Reassemble newline-delimited frames from whatever chunks a socket hands over. */
export function createFrameReader(): { push(chunk: string): string[] } {
	let buffer = "";
	return {
		push(chunk) {
			buffer += chunk;
			const lines = buffer.split("\n");
			buffer = lines.pop() ?? "";
			return lines.filter((line) => line.trim() !== "");
		},
	};
}
