import { describe, expect, test } from "bun:test";
import type { JobRecord } from "./types.ts";
import {
	JOB_OPS,
	PROTOCOL_VERSION,
	createFrameReader,
	decodeFrame,
	encodeFrame,
	type JobEvent,
	type JobRequest,
} from "./protocol.ts";

function record(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "sleep",
		command: "sleep 99",
		cwd: "/repo",
		pid: 4242,
		status: "running",
		exitCode: null,
		signal: null,
		startedAt: 10,
		finishedAt: null,
		logPath: "/repo/jobs/j1/log",
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "session-a",
		seen: false,
		held: false,
		lastLine: "",
		...overrides,
	};
}

/** One sample request per op, so a new op cannot be added without a case here. */
const SAMPLES: Record<(typeof JOB_OPS)[number], { seq: number } & Record<string, unknown>> = {
	start: {
		v: PROTOCOL_VERSION,
		seq: 1,
		op: "start",
		command: "bun test",
		cwd: "/repo",
		label: "test",
		wake: true,
		detached: true,
		stdin: true,
		timeoutMs: 5000,
	},
	list: { v: PROTOCOL_VERSION, seq: 2, op: "list" },
	status: { v: PROTOCOL_VERSION, seq: 3, op: "status", id: "j1" },
	logs: { v: PROTOCOL_VERSION, seq: 4, op: "logs", id: "j1", lines: 40 },
	send: { v: PROTOCOL_VERSION, seq: 5, op: "send", id: "j1", input: "hello", newline: false, eof: true },
	kill: { v: PROTOCOL_VERSION, seq: 6, op: "kill", id: "j1", signal: "SIGINT" },
	clear: { v: PROTOCOL_VERSION, seq: 7, op: "clear", all: true },
	markReported: { v: PROTOCOL_VERSION, seq: 8, op: "markReported", ids: ["j1", "j2"] },
	claim: { v: PROTOCOL_VERSION, seq: 9, op: "claim", id: "j1" },
	subscribe: { v: PROTOCOL_VERSION, seq: 10, op: "subscribe", sessionId: "session-a" },
};

/** The refusal sentence a line decoded to, which every refused case must carry. */
function refusalOf(line: string): string {
	const decoded = decodeFrame(line);
	expect(decoded.kind).toBe("refusal");
	if (decoded.kind !== "refusal") throw new Error("unreachable");
	expect(decoded.refusal.trim()).not.toBe("");
	return decoded.refusal;
}

describe("job protocol", () => {
	test("a request survives encode and decode with every field it carried", () => {
		const request: JobRequest = {
			v: PROTOCOL_VERSION,
			seq: 12,
			op: "start",
			command: "bun test",
			cwd: "/repo",
			label: "test",
			wake: true,
			detached: true,
			stdin: true,
			timeoutMs: 5000,
		};
		const decoded = decodeFrame(encodeFrame(request));
		expect(decoded).toEqual({ kind: "request", request });
	});

	test("a reply survives encode and decode, both a result and a refusal", () => {
		const answered = { v: PROTOCOL_VERSION, seq: 3, ok: true, result: { id: "j1" } } as const;
		expect(decodeFrame(encodeFrame(answered))).toEqual({ kind: "reply", reply: answered });
		const refused = { v: PROTOCOL_VERSION, seq: 4, ok: false, refusal: "job j1 is not running." } as const;
		expect(decodeFrame(encodeFrame(refused))).toEqual({ kind: "reply", reply: refused });
	});

	test("a push carrying a malformed job row is refused, not cached", () => {
		const broken = { ...record(), status: "sideways" };
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, event: "row", job: broken }))).toContain(
			"a row event needs a valid job",
		);
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, event: "outcome", job: { id: "j1" } }))).toContain(
			"an outcome event needs a valid job",
		);
		expect(
			refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, event: "replay", jobs: [record(), { id: "j2" }] })),
		).toContain("a replay carries an invalid job row");
	});

	test("the three pushes decode as events, not as answers", () => {
		const replay: JobEvent = { v: PROTOCOL_VERSION, event: "replay", jobs: [record()] };
		expect(decodeFrame(encodeFrame(replay))).toEqual({ kind: "event", event: replay });
		const row: JobEvent = { v: PROTOCOL_VERSION, event: "row", job: record({ status: "exited", exitCode: 0 }) };
		expect(decodeFrame(encodeFrame(row))).toEqual({ kind: "event", event: row });
		const outcome: JobEvent = { v: PROTOCOL_VERSION, event: "outcome", job: record({ status: "exited", exitCode: 0 }) };
		expect(decodeFrame(encodeFrame(outcome))).toEqual({ kind: "event", event: outcome });
	});

	test("every op decodes to its own request shape", () => {
		for (const op of JOB_OPS) {
			const decoded = decodeFrame(JSON.stringify(SAMPLES[op]));
			expect(decoded.kind).toBe("request");
			if (decoded.kind !== "request") continue;
			expect(decoded.request.op).toBe(op);
			expect(decoded.request.seq).toBe(SAMPLES[op].seq);
			expect(decoded.request.v).toBe(PROTOCOL_VERSION);
		}
	});

	test("an op this build does not know is refused, and the sentence names the ops it does", () => {
		const refusal = refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1, op: "reattach" }));
		expect(refusal).toContain("unknown op");
		expect(refusal).toContain("subscribe");
	});

	test("a line that is not JSON is refused rather than thrown", () => {
		expect(refusalOf("{not json")).toContain("not a JSON frame");
		expect(refusalOf("[1,2,3]")).toContain("must be a JSON object");
	});

	test("an empty line is refused", () => {
		expect(refusalOf("")).toContain("an empty frame");
		expect(refusalOf("   \n")).toContain("an empty frame");
	});

	test("a request with no seq, or one that is not a count, is refused", () => {
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, op: "list" }))).toContain("seq");
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: -1, op: "list" }))).toContain("seq");
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1.5, op: "list" }))).toContain("seq");
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: "3", op: "list" }))).toContain("seq");
	});

	test("a frame from another protocol version is refused, never guessed at", () => {
		expect(refusalOf(JSON.stringify({ ...SAMPLES.list, v: 1 }))).toContain("version 1");
		expect(refusalOf(JSON.stringify({ seq: 1, op: "list" }))).toContain("no version");
	});

	test("a kill naming a signal the tool surface does not offer is refused", () => {
		expect(refusalOf(JSON.stringify({ ...SAMPLES.kill, signal: "SIGHUP" }))).toContain("kill's signal");
		expect(refusalOf(JSON.stringify({ ...SAMPLES.kill, signal: 9 }))).toContain("kill's signal");
	});

	test("a markReported whose ids are not a list of ids is refused", () => {
		expect(refusalOf(JSON.stringify({ ...SAMPLES.markReported, ids: "j1" }))).toContain("markReported");
		expect(refusalOf(JSON.stringify({ ...SAMPLES.markReported, ids: [1, 2] }))).toContain("markReported");
		expect(refusalOf(JSON.stringify({ ...SAMPLES.markReported, ids: undefined }))).toContain("markReported");
	});

	test("a claim without a job id is refused", () => {
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1, op: "claim" }))).toContain("claim needs a job id");
		expect(refusalOf(JSON.stringify({ ...SAMPLES.claim, id: "" }))).toContain("claim needs a job id");
	});

	test("a request whose op is there but whose fields are not is refused by field name", () => {
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1, op: "start", command: " " }))).toContain(
			"start needs a command",
		);
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1, op: "status" }))).toContain("job id");
		expect(
			refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1, op: "start", command: "ls", timeoutMs: 0 })),
		).toContain("start's timeoutMs");
	});

	test("a refusal quotes the seq it refused, and only the handshake is fatal", () => {
		const refused = decodeFrame(JSON.stringify({ v: PROTOCOL_VERSION, seq: 7, op: "status" }));
		expect(refused.kind).toBe("refusal");
		if (refused.kind !== "refusal") return;
		expect(refused.seq).toBe(7);
		expect(refused.fatal).toBe(false);
	});

	test("a frame from another protocol version is fatal, and carries no seq it could quote", () => {
		const wrong = decodeFrame(JSON.stringify({ v: 1, seq: 7, op: "list" }));
		expect(wrong.kind === "refusal" && wrong.fatal).toBe(true);
		expect(wrong.kind === "refusal" && wrong.seq).toBe(7);
		const unreadable = decodeFrame("{not json");
		expect(unreadable.kind === "refusal" && unreadable.fatal).toBe(false);
		expect(unreadable.kind === "refusal" && unreadable.seq).toBeUndefined();
	});

	test("a frame carrying no op, no event and no ok is refused", () => {
		expect(refusalOf(JSON.stringify({ v: PROTOCOL_VERSION, seq: 1 }))).toContain("op, an event, or an ok");
	});

	test("the reader splits one chunk into frames and joins one split across two", () => {
		const reader = createFrameReader();
		const one = encodeFrame({ v: PROTOCOL_VERSION, seq: 1, op: "list" });
		const two = encodeFrame({ v: PROTOCOL_VERSION, seq: 2, op: "status", id: "j1" });
		expect(reader.push(`${one}${two}`)).toEqual([one.trim(), two.trim()]);
		expect(reader.push(one.slice(0, 7))).toEqual([]);
		expect(reader.push(one.slice(7))).toEqual([one.trim()]);
	});

	test("the reader never hands back a half line, and drops blank ones", () => {
		const reader = createFrameReader();
		expect(reader.push("\n\n")).toEqual([]);
		expect(reader.push('{"v":1,"seq":1,"op":"li')).toEqual([]);
		expect(reader.push('st"}\n\n')).toEqual(['{"v":1,"seq":1,"op":"list"}']);
	});
});
