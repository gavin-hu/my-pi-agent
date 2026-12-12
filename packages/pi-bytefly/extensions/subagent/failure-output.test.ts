/**
 * What a failed run hands the model, and what its details keep.
 *
 * Two budgets, not one: the model-facing text is capped by `MODEL_OUTPUT_CAP` as it always was,
 * while the details now persist a bounded `RunRecord` — a stderr *excerpt* rather than the
 * child's whole noise — so a 3 MiB stack trace fails the run without becoming the branch. The
 * record's other end, the log file that holds the whole stream, needs a spawn to exist; the
 * results here are hand-built, so these cases assert its absence and `log.test.ts` proves it.
 */

import { describe, expect, test } from "bun:test";
import { assistantMessage, fakeToolCtx, registerSubagentTool } from "../../../../test/helpers/fixtures/subagent.ts";
import { callTool } from "../../../../test/helpers/tools.ts";
import { MODEL_OUTPUT_CAP, RECORD_OUTPUT_CAP, RECORD_STDERR_CAP } from "./schema.ts";
import { emptyUsage } from "./stream.ts";
import type { SingleResult } from "./types.ts";

/** Three mebibytes of child noise, the size the report measured. */
const HUGE_STDERR = "npm ERR! build failed\n".repeat(Math.ceil((3 * 1024 * 1024) / 23));

/** What a record's bound allows: the cap itself, plus the truncation notice appended after it. */
const NOTICE_SLACK = 200;

/** A failure carrying the noise in `stderr`, which is what `getResultOutput` falls back to. */
function noisyFailure(agent: string): SingleResult {
	return {
		agent,
		task: "t",
		exitCode: 1,
		messages: [],
		stderr: HUGE_STDERR,
		usage: emptyUsage(),
		stopReason: "error",
	};
}

function call(tool: unknown, params: unknown) {
	return callTool(tool, params, fakeToolCtx());
}

/** Bytes of the reply, which is what the parent's context pays for. */
const replyBytes = (text: string): number => Buffer.byteLength(text, "utf8");

describe("a failed run's model-facing text", () => {
	test("single mode caps the child's stderr and keeps a bounded excerpt in the record", async () => {
		const tool = registerSubagentTool(async () => noisyFailure("explorer"));

		const result = await call(tool, { agent: "explorer", task: "build it" });
		const text: string = result.content[0].text;

		expect(result.isError).toBe(true);
		expect(text).toContain("Agent explorer error:");
		expect(replyBytes(text)).toBeLessThan(MODEL_OUTPUT_CAP + NOTICE_SLACK);
		expect(text).toContain("[Output truncated:");
		expect(text).toContain("Full output preserved in tool details.");
		const record = result.details.results[0];
		// The record keeps the tail, not the stream: bounded by its own cap, and 3 MiB smaller.
		expect(replyBytes(record.stderrExcerpt)).toBeLessThan(RECORD_STDERR_CAP + NOTICE_SLACK);
		expect(record.stderrExcerpt).not.toBe(HUGE_STDERR);
		expect(record.stderrExcerpt).toContain("build failed");
		// No spawn happened here, so no file was opened for the stream: the log is proven by
		// `log.test.ts`, which runs a real child through the injected spawn seam.
		expect(record.logPath).toBeUndefined();
	});

	test("a failing step caps its stderr and keeps a bounded excerpt in the record", async () => {
		const tool = registerSubagentTool(async (options) =>
			options.agentName === "planner"
				? noisyFailure("planner")
				: {
						agent: options.agentName,
						task: "t",
						exitCode: 0,
						messages: [assistantMessage("found it")],
						stderr: "",
						usage: emptyUsage(),
					},
		);

		const result = await call(tool, {
			steps: [
				{ id: "one", agent: "explorer", task: "one" },
				{ id: "two", agent: "planner", task: "two", from: ["one"] },
			],
		});
		const text: string = result.content[0].text;

		expect(result.isError).toBe(true);
		expect(text).toContain("[two] planner · failed");
		expect(replyBytes(text)).toBeLessThan(MODEL_OUTPUT_CAP + NOTICE_SLACK);
		expect(text).toContain("[Output truncated:");
		// The step that succeeded keeps no noise, and the one that failed keeps an excerpt.
		const [first, second] = result.details.results;
		expect(first.stderrExcerpt).toBe("");
		expect(replyBytes(second.stderrExcerpt)).toBeLessThan(RECORD_STDERR_CAP + NOTICE_SLACK);
		expect(second.stderrExcerpt).not.toBe(HUGE_STDERR);
		expect(second.logPath).toBeUndefined();
	});

	test("a successful single reply is returned whole, while the record stays bounded", async () => {
		const big = "x".repeat(MODEL_OUTPUT_CAP + 1_000);
		const tool = registerSubagentTool(async (options) => ({
			agent: options.agentName,
			task: "t",
			exitCode: 0,
			messages: [assistantMessage(big)],
			stderr: "",
			usage: emptyUsage(),
		}));

		const result = await call(tool, { agent: "explorer", task: "summarise" });

		expect(result.isError).toBeUndefined();
		// Only a failure is noise, so the reply reaches the model whole.
		expect(result.content[0].text).toBe(big);
		// The record is bounded either way, which is what keeps the branch small.
		const record = result.details.results[0];
		expect(replyBytes(record.finalOutput)).toBeLessThan(RECORD_OUTPUT_CAP + NOTICE_SLACK);
		expect(record.finalOutput).not.toBe(big);
	});
});
