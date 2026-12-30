/**
 * The notify capability: the `notify` section of `bytefly.json`, the method
 * choice and the delivery per surface, the body wording, and the three triggers
 * the registration wires to Pi's events and the job bus.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { JOB_FINISHED_CHANNEL, type JobFinishedEvent } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { DEFAULT_NOTIFY_CONFIG, MAX_TITLE_LENGTH, loadNotifyConfig, normalizeNotifyConfig } from "./config.ts";
import { resolveMethod, sendNotification, type NotifySeams } from "./dispatch.ts";
import { formatInputBody, formatJobBody, formatTurnBody, sessionLabel } from "./format.ts";
import { registerNotify } from "./register.ts";
import type { NotifyConfig, NotifyMethod } from "./types.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `bytefly-notify-${label}-`));
	roots.push(dir);
	return dir;
}

/** The env vars that would redirect a config read: the suite's own agent dir, and the
 * worktree/checkout binding a session started inside a worktree inherits, which would make
 * every temp cwd read the checkout's project document instead of its own. */
const CONFIG_ENV = ["PI_CODING_AGENT_DIR", "PI_WORKTREE_MAIN", "PI_WORKTREE_ROOT"] as const;

async function withEnv<T>(agentDir: string, fn: () => T | Promise<T>): Promise<T> {
	const saved = CONFIG_ENV.map((name) => [name, process.env[name]] as const);
	delete process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	try {
		return await fn();
	} finally {
		for (const [name, value] of saved) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
}

function writeDocument(dir: string, document: Record<string, unknown>): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "bytefly.json"), JSON.stringify(document));
}

function enabled(overrides: Partial<NotifyConfig> = {}): NotifyConfig {
	return { ...DEFAULT_NOTIFY_CONFIG, enabled: true, ...overrides };
}

interface Recorder {
	seams: NotifySeams;
	written: string[];
	ran: { command: string; args: string[] }[];
}

function recorder(
	options: {
		platform?: NodeJS.Platform;
		env?: Record<string, string | undefined>;
		isTTY?: boolean;
		windowsShell?: string;
	} = {},
): Recorder {
	const written: string[] = [];
	const ran: { command: string; args: string[] }[] = [];
	const seams: NotifySeams = {
		platform: options.platform ?? "linux",
		env: options.env ?? {},
		stdout: {
			isTTY: options.isTTY ?? false,
			write: (chunk) => {
				written.push(chunk);
				return true;
			},
		},
		...(options.windowsShell === undefined ? {} : { windowsShell: options.windowsShell }),
		run: (command, args) => {
			ran.push({ command, args });
		},
	};
	return { seams, written, ran };
}

const FINISHED: JobFinishedEvent = { id: "j1", label: "build", status: "exited", exitCode: 0, signal: null };

describe("normalizeNotifyConfig", () => {
	test("returns the base for a missing object or an empty section", () => {
		expect(normalizeNotifyConfig(undefined, DEFAULT_NOTIFY_CONFIG)).toEqual(DEFAULT_NOTIFY_CONFIG);
		expect(normalizeNotifyConfig({}, DEFAULT_NOTIFY_CONFIG)).toEqual(DEFAULT_NOTIFY_CONFIG);
	});

	test("is off by default", () => {
		expect(DEFAULT_NOTIFY_CONFIG.enabled).toBe(false);
	});

	test("reads each flag and falls back on a wrong type", () => {
		const config = normalizeNotifyConfig(
			{ enabled: true, turnFinished: false, needsInput: "yes", jobFinished: true },
			DEFAULT_NOTIFY_CONFIG,
		);
		expect(config.enabled).toBe(true);
		expect(config.turnFinished).toBe(false);
		expect(config.needsInput).toBe(true);
		expect(config.jobFinished).toBe(true);
	});

	test("accepts a known method and rejects an unknown one", () => {
		expect(normalizeNotifyConfig({ method: "notify-send" }, DEFAULT_NOTIFY_CONFIG).method).toBe("notify-send");
		expect(normalizeNotifyConfig({ method: "carrier-pigeon" }, DEFAULT_NOTIFY_CONFIG).method).toBe("auto");
	});

	test("trims the title and clamps it to the label budget", () => {
		expect(normalizeNotifyConfig({ title: "  Deploy  " }, DEFAULT_NOTIFY_CONFIG).title).toBe("Deploy");
		expect(normalizeNotifyConfig({ title: "x".repeat(80) }, DEFAULT_NOTIFY_CONFIG).title).toHaveLength(
			MAX_TITLE_LENGTH,
		);
		expect(normalizeNotifyConfig({ title: "   " }, DEFAULT_NOTIFY_CONFIG).title).toBe("Pi");
	});
});

describe("loadNotifyConfig", () => {
	test("layers the global file under the project file and ignores a malformed one", async () => {
		const agentDir = tempDir("agent");
		const cwd = tempDir("project");
		await withEnv(agentDir, () => {
			expect(loadNotifyConfig(cwd)).toEqual(DEFAULT_NOTIFY_CONFIG);

			writeDocument(agentDir, { notify: { enabled: false, method: "toast", title: "Build" } });
			writeDocument(join(cwd, ".pi"), { notify: { enabled: true, method: "osc99" } });
			const config = loadNotifyConfig(cwd);
			expect(config.enabled).toBe(true);
			expect(config.method).toBe("osc99");
			expect(config.title).toBe("Build");

			mkdirSync(join(cwd, ".pi"), { recursive: true });
			writeFileSync(join(cwd, ".pi", "bytefly.json"), "{ not json");
			expect(loadNotifyConfig(cwd)).toEqual({ ...DEFAULT_NOTIFY_CONFIG, method: "toast", title: "Build" });
		});
	});
});

describe("resolveMethod", () => {
	test("returns an explicit method unchanged", () => {
		expect(resolveMethod("osc99", recorder().seams)).toBe("osc99");
	});

	const cases: Array<[string, Parameters<typeof recorder>[0], NotifyMethod]> = [
		["Windows Terminal", { env: { WT_SESSION: "1" } }, "toast"],
		["Kitty", { env: { KITTY_WINDOW_ID: "1" } }, "osc99"],
		["WezTerm", { env: { TERM_PROGRAM: "WezTerm" } }, "osc777"],
		["iTerm2", { env: { TERM_PROGRAM: "iTerm.app" } }, "osc777"],
		["Ghostty", { env: { GHOSTTY_RESOURCES_DIR: "/x" } }, "osc777"],
		["a plain Windows host", { platform: "win32" }, "toast"],
		["a Linux TTY", { platform: "linux", isTTY: true }, "osc777"],
		["a headless macOS host", { platform: "darwin" }, "osascript"],
		["a headless Linux host", { platform: "linux" }, "notify-send"],
	];
	for (const [name, options, expected] of cases) {
		test(`auto picks ${expected} for ${name}`, () => {
			expect(resolveMethod("auto", recorder(options).seams)).toBe(expected);
		});
	}
});

describe("sendNotification", () => {
	test("does nothing while the capability is off or the sanitized body is empty", () => {
		const off = recorder({ isTTY: true });
		sendNotification({ ...DEFAULT_NOTIFY_CONFIG, enabled: false }, "Pi", "done", off.seams);
		const empty = recorder({ isTTY: true });
		sendNotification(enabled({ method: "osc777" }), "Pi", " \u0007 ", empty.seams);
		expect(off.written).toEqual([]);
		expect(off.ran).toEqual([]);
		expect(empty.written).toEqual([]);
	});

	test("writes an OSC 777 sequence on a TTY and skips it off one", () => {
		const tty = recorder({ isTTY: true });
		sendNotification(enabled({ method: "osc777" }), "Pi", "Turn finished", tty.seams);
		expect(tty.written).toEqual(["\x1b]777;notify;Pi;Turn finished\x07"]);

		const pipe = recorder({ isTTY: false });
		sendNotification(enabled({ method: "osc777" }), "Pi", "Turn finished", pipe.seams);
		expect(pipe.written).toEqual([]);
	});

	test("neutralizes control characters and semicolons in an OSC title", () => {
		const r = recorder({ isTTY: true });
		sendNotification(enabled({ method: "osc777" }), "a\u0007b;c", "line\u001b\nbreak", r.seams);
		expect(r.written).toEqual(["\x1b]777;notify;a b c;line break\x07"]);
	});

	test("writes the two-part OSC 99 sequence", () => {
		const r = recorder({ isTTY: true });
		sendNotification(enabled({ method: "osc99" }), "Pi", "Waiting", r.seams);
		expect(r.written).toEqual(["\x1b]99;i=1:d=0;Pi\x1b\\", "\x1b]99;i=1:p=body;Waiting\x1b\\"]);
	});

	test("spawns the Windows toast script through the node list's Item(0)", () => {
		const r = recorder({ platform: "win32" });
		sendNotification(enabled({ method: "toast" }), "Pi", "it's done", r.seams);
		expect(r.ran).toHaveLength(1);
		expect(r.ran[0]?.command).toBe("powershell.exe");
		expect(r.ran[0]?.args).toContain("-Command");
		const script = r.ran[0]?.args.at(-1) ?? "";
		expect(script).toContain("$nodes.Item(0).AppendChild");
		expect(script).not.toContain("GetElementsByTagName('text')[0]");
		expect(script).toContain("it''s done");
	});

	test("runs the Windows toast through the resolved PowerShell executable", () => {
		const r = recorder({ platform: "win32", windowsShell: "pwsh" });
		sendNotification(enabled({ method: "toast" }), "Pi", "done", r.seams);
		expect(r.ran[0]?.command).toBe("pwsh");
	});

	test("runs osascript with a display notification and notify-send with both arguments", () => {
		const mac = recorder({ platform: "darwin" });
		sendNotification(enabled({ method: "osascript" }), "Pi", "Turn finished", mac.seams);
		expect(mac.ran).toEqual([
			{ command: "osascript", args: ["-e", 'display notification "Turn finished" with title "Pi"'] },
		]);

		const linux = recorder({ platform: "linux" });
		sendNotification(enabled({ method: "notify-send" }), "Pi", "Job j1 failed", linux.seams);
		expect(linux.ran).toEqual([{ command: "notify-send", args: ["Pi", "Job j1 failed"] }]);
	});
});

describe("notification text", () => {
	test("sessionLabel prefers a sanitized session name and falls back to the cwd folder", () => {
		expect(sessionLabel("feature\trefactor", "/home/u/repo/project")).toBe("feature refactor");
		expect(sessionLabel(undefined, "/home/u/repo/project")).toBe("project");
		expect(sessionLabel("", "/home/u/repo/project/")).toBe("project");
		expect(sessionLabel(undefined, "/")).toBe("session");
	});

	test("a finished turn names the session", () => {
		expect(formatTurnBody("project")).toBe("Turn finished · project");
	});

	test("an input prompt includes its title when it has one and sanitizes both fields", () => {
		expect(formatInputBody("select", "Deploy where?", "project")).toBe(
			"Waiting for input (select): Deploy where? · project",
		);
		expect(formatInputBody("confirm", undefined, "project")).toBe("Waiting for input (confirm) · project");
		expect(formatInputBody("select\u001b", "ok\u0007", "project")).toBe("Waiting for input (select): ok · project");
	});

	test("a job body reads the ending, its exit code and its label", () => {
		expect(formatJobBody(FINISHED)).toBe("Job j1 finished · build");
		expect(formatJobBody({ ...FINISHED, status: "failed", exitCode: 2 })).toBe("Job j1 failed (2) · build");
		expect(formatJobBody({ ...FINISHED, status: "killed", exitCode: null, signal: "SIGTERM" })).toBe(
			"Job j1 was killed · build",
		);
		expect(formatJobBody({ ...FINISHED, status: "unknown", exitCode: null })).toBe("Job j1 finished · build");
		expect(formatJobBody({ ...FINISHED, label: "  " })).toBe("Job j1 finished");
	});
});

type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;
type Channel = (data: unknown) => void;

interface Harness {
	written: string[];
	events: { emit(channel: string, data: unknown): void; count(channel: string): number };
	handle: { notify(body: string): void };
	emit(event: string, payload?: Record<string, unknown>): Promise<void>;
	config: (document: Record<string, unknown>) => void;
}

/**
 * A notify registration over recording seams with `bytefly.json` written in a
 * temp agent dir, so the config `session_start` reads is the suite's own.
 */
async function scenario(
	document: Record<string, unknown> | undefined,
	fn: (harness: Harness) => Promise<void>,
): Promise<void> {
	const agentDir = tempDir("agent");
	const cwd = tempDir("project");
	await withEnv(agentDir, async () => {
		if (document) writeDocument(agentDir, document);
		const r = recorder({ isTTY: true });
		const handlers = new Map<string, Handler[]>();
		const subscriptions: Array<{ channel: string; handler: Channel }> = [];
		const pi = {
			on: (event: string, handler: Handler) => {
				const list = handlers.get(event) ?? [];
				list.push(handler);
				handlers.set(event, list);
			},
			events: {
				on: (channel: string, handler: Channel) => {
					const entry = { channel, handler };
					subscriptions.push(entry);
					return () => {
						const index = subscriptions.indexOf(entry);
						if (index >= 0) subscriptions.splice(index, 1);
					};
				},
			},
		} as unknown as ExtensionAPI;
		const ctx = {
			cwd,
			sessionManager: { getSessionName: () => "project" },
		} as unknown as ExtensionContext;
		const handle = registerNotify(pi, { seams: r.seams });
		const emit = async (event: string, payload: Record<string, unknown> = {}): Promise<void> => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		};
		await fn({
			written: r.written,
			events: {
				emit: (channel, data) => {
					for (const entry of [...subscriptions].filter((sub) => sub.channel === channel)) entry.handler(data);
				},
				count: (channel) => subscriptions.filter((sub) => sub.channel === channel).length,
			},
			handle,
			emit,
			config: (next) => writeDocument(agentDir, next),
		});
	});
}

describe("registerNotify — turn finished", () => {
	test("notifies once a run settles, but not when aborted or gated off", async () => {
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_settled", { aborted: false });
			expect(h.written).toEqual(["\x1b]777;notify;Pi;Turn finished · project\x07"]);
		});
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_settled", { aborted: true });
			expect(h.written).toEqual([]);
		});
		await scenario({ notify: { enabled: true, method: "osc777", turnFinished: false } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_settled", { aborted: false });
			expect(h.written).toEqual([]);
		});
		await scenario({ notify: { enabled: false, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_settled", { aborted: false });
			expect(h.written).toEqual([]);
		});
	});
});

describe("registerNotify — needs input", () => {
	test("notifies for a prompt opened during a run and stays silent for one while idle", async () => {
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_start");
			await h.emit("ui_prompt_start", { kind: "select", title: "Deploy where?" });
			expect(h.written).toEqual(["\x1b]777;notify;Pi;Waiting for input (select): Deploy where? · project\x07"]);
		});
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("ui_prompt_start", { kind: "custom", title: "Extensions" });
			expect(h.written).toEqual([]);
		});
	});

	test("stops treating a run as active once it settles", async () => {
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_start");
			await h.emit("agent_settled", { aborted: false });
			await h.emit("ui_prompt_start", { kind: "confirm", title: "Again?" });
			expect(h.written).toHaveLength(1);
		});
	});
});

describe("registerNotify — background jobs", () => {
	test("notifies when the job bus announces a completion, honoring its flag and the payload guard", async () => {
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			h.events.emit(JOB_FINISHED_CHANNEL, FINISHED);
			expect(h.written).toEqual(["\x1b]777;notify;Pi;Job j1 finished · build\x07"]);
		});
		await scenario({ notify: { enabled: true, method: "osc777", jobFinished: false } }, async (h) => {
			await h.emit("session_start");
			h.events.emit(JOB_FINISHED_CHANNEL, FINISHED);
			expect(h.written).toEqual([]);
		});
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			h.events.emit(JOB_FINISHED_CHANNEL, { id: "j1" });
			expect(h.written).toEqual([]);
		});
	});

	test("one subscription per start, dropped on shutdown", async () => {
		await scenario({ notify: { enabled: true, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("session_start");
			expect(h.events.count(JOB_FINISHED_CHANNEL)).toBe(1);
			h.events.emit(JOB_FINISHED_CHANNEL, FINISHED);
			expect(h.written).toHaveLength(1);

			await h.emit("session_shutdown");
			expect(h.events.count(JOB_FINISHED_CHANNEL)).toBe(0);
			h.events.emit(JOB_FINISHED_CHANNEL, FINISHED);
			expect(h.written).toHaveLength(1);
		});
	});

	test("re-reads its section on the next session start", async () => {
		await scenario({ notify: { enabled: false, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			await h.emit("agent_settled", { aborted: false });
			expect(h.written).toEqual([]);

			h.config({ notify: { enabled: true, method: "osc777", title: "Build" } });
			await h.emit("session_start");
			await h.emit("agent_settled", { aborted: false });
			expect(h.written).toEqual(["\x1b]777;notify;Build;Turn finished · project\x07"]);
		});
	});
});

describe("registerNotify — the handle", () => {
	test("sends one notification with the configured title and is inert while off", async () => {
		await scenario({ notify: { enabled: true, method: "osc777", title: "Build" } }, async (h) => {
			await h.emit("session_start");
			h.handle.notify("2 background jobs finished · j1, j2");
			expect(h.written).toEqual(["\x1b]777;notify;Build;2 background jobs finished · j1, j2\x07"]);
		});
		await scenario({ notify: { enabled: false, method: "osc777" } }, async (h) => {
			await h.emit("session_start");
			h.handle.notify("2 background jobs finished");
			expect(h.written).toEqual([]);
		});
	});
});
