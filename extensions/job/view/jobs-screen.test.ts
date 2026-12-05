import { describe, expect, test } from "bun:test";
import { TailResult } from "../../../lib/surface/tui/tool.ts";
import { jobTail } from "../render.ts";
import { JobListComponent } from "./jobs-screen.ts";
import type { JobRecord } from "../types.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";

function record(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "build",
		command: "npm run build",
		cwd: "/repo",
		pid: 1234,
		status: "running",
		exitCode: null,
		signal: null,
		startedAt: 0,
		finishedAt: null,
		logPath: "/tmp/j1.log",
		droppedBytes: 0,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "s1",
		seen: false,
		held: false,
		lastLine: "",
		statusPath: null,
		startToken: null,
		...overrides,
	};
}

function makeComponent(
	jobs: JobRecord[],
	callbacks: Partial<{
		sessionId: () => string;
		logs: (id: string) => { lines: string[]; more?: boolean };
		drop: (job: JobRecord) => Promise<string>;
	}>,
	rows = 12,
) {
	/** What the one door was asked to end, in the order it was asked. */
	const dropped: Array<Pick<JobRecord, "id" | "status" | "held">> = [];
	const component = new JobListComponent(
		() => jobs,
		fakeTheme,
		{
			sessionId: callbacks.sessionId ?? (() => "s1"),
			logs: callbacks.logs ?? (() => ({ lines: [] })),
			drop:
				callbacks.drop ??
				(async (job) => {
					dropped.push({ id: job.id, status: job.status, held: job.held });
					return `Dropped ${job.id}.`;
				}),
		},
		() => {},
		() => {},
		rows,
	);
	return { component, dropped };
}

describe("the job result block", () => {
	test("tags another session's row in the transcript result", () => {
		const jobs = [record({ id: "j1", sessionId: "s1" }), record({ id: "j9", sessionId: "peer" })];
		const lines = new TailResult(jobTail({ kind: "list", jobs, more: 0, sessionId: "s1" }), fakeTheme).render(70);
		expect(lines[1]).toContain("j1");
		expect(lines[1]).not.toContain("peer");
		expect(lines[2]).toContain("j9");
		expect(lines[2]).toContain("peer");
	});
});

describe("JobListComponent", () => {
	test("x stops a running job of this session's, after a prompt that names the act", () => {
		const { component, dropped } = makeComponent([record({ id: "j1", status: "running" })], {});
		component.handleInput("x");
		expect(component.render(70).join("\n")).toContain("Stop j1 (build)? y/N");
		component.handleInput("y");
		expect(dropped).toEqual([{ id: "j1", status: "running", held: false }]);
	});

	test("x clears a settled job of this session's by the id it named, and names its outcome", () => {
		const settled = record({ id: "j5", status: "failed", exitCode: 1, seen: true, finishedAt: 90 });
		const { component, dropped } = makeComponent([settled], {});
		component.handleInput("x");
		expect(component.render(70).join("\n")).toContain("Clear j5 (exit 1)? y/N");
		component.handleInput("y");
		expect(dropped.map((job) => job.id)).toEqual(["j5"]);
	});

	test("x on a held row takes the outcome over and says what dropping it costs", () => {
		const held = record({ id: "j9", status: "failed", exitCode: 1, held: true, sessionId: "stopped", finishedAt: 90 });
		const { component, dropped } = makeComponent([held], {});
		component.handleInput("x");
		expect(component.render(70).join("\n")).toContain("Take and drop j9? Its outcome was never reported. y/N");
		component.handleInput("y");
		// The door does the claim, then the clear: the screen's one call carries the whole act.
		expect(dropped.map((job) => job.id)).toEqual(["j9"]);
	});

	test("a peer's live job is refused, with the move that would work", () => {
		const peer = record({ id: "j4", status: "running", sessionId: "s2" });
		const { component, dropped } = makeComponent([peer], {});
		component.handleInput("x");
		expect(component.render(70).join("\n")).toContain("j4 is another session's; it is told when it ends.");
		expect(dropped).toEqual([]);
	});

	test("a row that is gone by the time the question is answered is reported, not dropped", async () => {
		let jobs = [record({ id: "j1", status: "running" })];
		const dropped: string[] = [];
		const component = new JobListComponent(
			() => jobs,
			fakeTheme,
			{
				sessionId: () => "s1",
				logs: () => ({ lines: [] }),
				drop: async (job) => {
					dropped.push(job.id);
					return `Dropped ${job.id}.`;
				},
			},
			() => {},
			() => {},
			12,
		);
		component.handleInput("x");
		jobs = [];
		component.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(dropped).toEqual([]);
		expect(component.render(70).join("\n")).toContain("j1 is gone.");
	});

	test("d, K and a are not keys: no prompt, no door", () => {
		for (const key of ["d", "K", "a"]) {
			const { component, dropped } = makeComponent([record({ id: "j1", status: "running" })], {});
			component.handleInput(key);
			expect(component.render(70).join("\n")).not.toContain("y/N");
			expect(dropped).toEqual([]);
		}
	});

	test("the list leads with the outcome nobody was told, whatever its age", () => {
		const old = record({ id: "j0", status: "failed", exitCode: 1, seen: false, startedAt: -9_000, finishedAt: -8_000 });
		const running = record({ id: "j1", status: "running", startedAt: 10 });
		const done = record({ id: "j2", status: "exited", exitCode: 0, seen: true, startedAt: 20, finishedAt: 30 });
		const { component } = makeComponent([done, running, old], {}, 24);
		const text = component.render(70).join("\n");
		expect(text.indexOf("j0")).toBeGreaterThan(-1);
		expect(text.indexOf("j0")).toBeLessThan(text.indexOf("j1"));
		// The summary counts in the same order, so the first number is the same fact.
		expect(text).toContain("1 unreported");
	});

	test("a peer's row is drawn read-only, and a held one says nobody owns it", () => {
		const jobs = [
			record({ id: "j4", status: "exited", exitCode: 0, seen: true, sessionId: "s2", finishedAt: 5 }),
			record({ id: "j9", status: "failed", exitCode: 1, held: true, sessionId: "stopped", finishedAt: 5 }),
		];
		const { component } = makeComponent(jobs, {}, 24);
		const text = component.render(70).join("\n");
		expect(text).toContain("peer");
		expect(text).toContain("held");
	});

	test("shows a counts summary and a focused detail pane", () => {
		const jobs = [
			record({ id: "j1", status: "running", lastLine: "compiled 42 modules" }),
			record({ id: "j0", status: "failed", exitCode: 1, pid: null, startedAt: -5000, finishedAt: -4_000 }),
		];
		const { component } = makeComponent(jobs, {});
		const text = component.render(70).join("\n");
		// The summary counts in the list's order: what needs a person first, the total last.
		expect(text).toContain("1 unreported · 1 failed · 1 running · 2 jobs");
		// The failed row nobody was told about leads, so the pane below is its facts.
		expect(text).toContain("command: npm run build");
		expect(text).toContain("cwd: /repo · exit 1");
		// The block is three lines at most; the record's other facts are the pane's.
		expect(text).not.toContain("unreported:");
	});

	test("the pane states the outcome nobody was told about, and the flags", () => {
		const job = record({ id: "j9", status: "failed", exitCode: 1, seen: false, stdin: true, finishedAt: 90 });
		const { component } = makeComponent([job], { logs: () => ({ lines: ["boom"] }) });
		component.handleInput("l");
		const text = component.render(90).join("\n");
		expect(text).toContain("flags: stdin");
		expect(text).toContain("unreported: the agent has not been told");
	});

	test("shows whether the log pane follows the tail or is paused", () => {
		const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
		const { component } = makeComponent([record()], { logs: () => ({ lines }) });
		component.handleInput("l");
		expect(component.render(80).join("\n")).toContain("following");
		component.handleInput("\u001b[A"); // scroll up one line
		expect(component.render(80).join("\n")).toContain("paused");
	});

	test("the log header names the job", () => {
		const { component } = makeComponent([record()], { logs: () => ({ lines: [] }) });
		component.handleInput("l");
		expect(component.render(60).join("\n")).toContain("Job Logs · j1 build");
	});

	test("the log pane names the log file and notes a bounded tail", () => {
		const { component } = makeComponent([record()], { logs: () => ({ lines: ["a", "b"], more: true }) });
		component.handleInput("l");
		const text = component.render(80).join("\n");
		expect(text).toContain("/tmp/j1.log");
		expect(text).toContain("showing last 2 lines");
	});

	test("omits the tail note when the whole log fits", () => {
		const { component } = makeComponent([record()], { logs: () => ({ lines: ["a"], more: false }) });
		component.handleInput("l");
		const text = component.render(80).join("\n");
		expect(text).toContain("/tmp/j1.log");
		expect(text).not.toContain("showing last");
	});

	test("does not repaint the log pane when the tail is unchanged", () => {
		let renders = 0;
		const component = new JobListComponent(
			() => [record()],
			fakeTheme,
			{ sessionId: () => "s1", logs: () => ({ lines: ["a", "b"] }), drop: async () => "Dropped." },
			() => {},
			() => {
				renders++;
			},
			12,
		);
		component.handleInput("l");
		const afterOpen = renders;
		component.refreshLogs("j1"); // identical tail
		expect(renders).toBe(afterOpen);
		component.setLogs("j1 build", ["a", "c"]); // changed tail
		expect(renders).toBe(afterOpen + 1);
	});

	test("shows the no-output note for an empty log tail", () => {
		const { component } = makeComponent([record()], { logs: () => ({ lines: [] }) });
		component.handleInput("l");
		expect(component.render(40).join("\n")).toContain("No output yet.");
	});

	test("log pane shows raw lines, not the model-facing header", () => {
		const { component } = makeComponent([record()], { logs: () => ({ lines: ["line one", "line two"] }) });
		component.handleInput("l");
		const text = component.render(40).join("\n");
		expect(text).toContain("line two");
		expect(text).not.toContain("output:");
	});
});
