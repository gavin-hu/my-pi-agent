import { describe, expect, test } from "bun:test";
import { TailResult } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { jobTail } from "../render.ts";
import { JobListComponent } from "./jobs-screen.ts";
import type { JobRecord } from "../types.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";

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

	test("the board opens on the lane that needs you, whatever the age", () => {
		const old = record({ id: "j0", status: "failed", exitCode: 1, seen: false, startedAt: -9_000, finishedAt: -8_000 });
		const running = record({ id: "j1", status: "running", startedAt: 10 });
		const done = record({ id: "j2", status: "exited", exitCode: 0, seen: true, startedAt: 20, finishedAt: 30 });
		const { component } = makeComponent([done, running, old], {}, 24);
		const text = component.render(70).join("\n");
		// The lane is the filter: the outcome nobody was told is on screen and the settled one is not,
		// while the strip still counts the lanes the reader is not looking at.
		expect(text).toContain("Jobs · Needs you");
		expect(text).toContain("j0");
		expect(text).not.toContain("j2");
		expect(text).toContain("Settled 1");
		component.handleInput("\t");
		expect(component.render(70).join("\n")).toContain("Jobs · Running");
		expect(component.render(70).join("\n")).toContain("j1");
	});

	test("a peer's row is drawn in its own lane, read-only, and a held one says nobody owns it", () => {
		const jobs = [
			record({ id: "j4", status: "exited", exitCode: 0, seen: true, sessionId: "s2", finishedAt: 5 }),
			record({ id: "j9", status: "failed", exitCode: 1, held: true, sessionId: "stopped", finishedAt: 5 }),
		];
		const { component, dropped } = makeComponent(jobs, {}, 24);
		const needs = component.render(70).join("\n");
		expect(needs).toContain("Jobs · Needs you");
		expect(needs).toContain("held");
		expect(needs).not.toContain("j4");
		// Running and Settled are empty lanes here, so the peer's row is three tabs away.
		component.handleInput("\t");
		component.handleInput("\t");
		component.handleInput("\t");
		const others = component.render(70).join("\n");
		expect(others).toContain("Jobs · Others");
		expect(others).toContain("peer");
		// The verb explains rather than acting, and its hint is not offered for a row it would refuse.
		expect(others).not.toContain("x drop");
		component.handleInput("x");
		expect(component.render(70).join("\n")).toContain("j4 is another session's");
		expect(dropped).toEqual([]);
	});

	test("shows the lane strip and a focused detail pane", () => {
		const jobs = [
			record({ id: "j1", status: "running", lastLine: "compiled 42 modules" }),
			record({ id: "j0", status: "failed", exitCode: 1, pid: null, startedAt: -5000, finishedAt: -4_000 }),
		];
		// Twenty rows, because the ladder sheds the footnote on a slot too short to hold it beside three
		// body rows: at the harness's twelve there is no footnote to read, which is the next case's point.
		const { component } = makeComponent(jobs, {}, 20);
		const text = component.render(70).join("\n");
		// Every lane's count in the order the tabs ring, and the title rule names the one on screen.
		expect(text).toContain("Needs you 1 · Running 1 · Settled 0 · Others 0");
		expect(text).toContain("Jobs · Needs you");
		// The failed row nobody was told about is this lane's, so the footnote below is its facts.
		expect(text).toContain("command: npm run build");
		expect(text).toContain("cwd: /repo");
		// The footnote is three lines at most; the record's other facts are the pane's.
		expect(text).not.toContain("unreported:");
	});

	test("Tab rings the lanes forward and Shift+Tab back, over the empty ones too", () => {
		const jobs = [record({ id: "j1", status: "running", startedAt: 9 })];
		const { component } = makeComponent(jobs, {}, 24);
		const rule = (): string => component.render(70)[0] ?? "";
		expect(rule()).toContain("Running");
		component.handleInput("\t");
		expect(rule()).toContain("Settled");
		component.handleInput("\t");
		expect(rule()).toContain("Others");
		component.handleInput("\t");
		expect(rule()).toContain("Needs you");
		component.handleInput("\u001b[Z");
		expect(rule()).toContain("Others");
	});

	test("a lane with no row says what its absence means", () => {
		const { component } = makeComponent([record({ id: "j1", status: "running" })], {}, 24);
		component.handleInput("\t");
		expect(component.render(70).join("\n")).toContain("Nothing of yours has settled without being reported.");
	});

	test("an empty store draws four zeroes and says how to start one", () => {
		// The strip is the map of what `Tab` reaches, so it is drawn on a fresh store too: hiding it
		// advertised a key that still worked, and left the rule naming a lane nobody could see.
		const { component } = makeComponent([], {}, 24);
		const text = component.render(70).join("\n");
		expect(text).toContain("No background jobs.");
		expect(text).toContain("Jobs · Needs you");
		expect(text).toContain("Needs you 0 · Running 0 · Settled 0 · Others 0");
	});

	test("the one verb's hint survives a narrow row where the Enter hint would not", () => {
		const { component } = makeComponent([record({ id: "j1", status: "running" })], {}, 24);
		expect(component.render(44).join("\n")).toContain("x stop");
	});

	test("the pane leads with the verdict, then the flags and what dropping it costs", () => {
		const job = record({ id: "j9", status: "failed", exitCode: 1, seen: false, stdin: true, finishedAt: 3000 });
		const { component } = makeComponent([job], { logs: () => ({ lines: ["boom"] }) });
		component.handleInput("l");
		const text = component.render(90).join("\n");
		// The verdict is the pane's first fact: the mark, then the outcome, the clock and the tag.
		expect(text).toContain("✗ exit 1 · 3.0s · unreported");
		expect(text).toContain("flags: stdin");
		expect(text).toContain("unreported: no turn was told, so dropping it discards it");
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
