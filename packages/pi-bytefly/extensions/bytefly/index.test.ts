/**
 * The composition root: the factory registers every surface and does no session
 * work, the disable gate is honoured, and the mode-key lifecycle attaches,
 * releases, re-seats across a replaced session and drops a stale load.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Defer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import bytefly from "./index.ts";
import type { EditorFactory, ModeEditorHost, ModeKeyHandle } from "./composer/mode/editor.ts";

type ModeModule = typeof import("./composer/mode/editor.ts");
type OnHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

interface Records {
	markdownTransformers: number;
	messageRenderers: string[];
	entryRenderers: string[];
	toolRenderers: number;
	tools: string[];
	commands: string[];
	busChannels: string[];
	sent: unknown[];
	appended: number;
	messages: unknown[];
}

interface Harness {
	records: Records;
	handlers: Map<string, OnHandler[]>;
	factory(): void;
	last(event: string): OnHandler;
	loadCalls(): number;
	setTorn(value: boolean): void;
}

function harness(
	options: { load?: () => Promise<ModeModule>; defer?: Defer; getAllToolsThrows?: () => boolean } = {},
): Harness {
	const records: Records = {
		markdownTransformers: 0,
		messageRenderers: [],
		entryRenderers: [],
		toolRenderers: 0,
		tools: [],
		commands: [],
		busChannels: [],
		sent: [],
		appended: 0,
		messages: [],
	};
	const handlers = new Map<string, OnHandler[]>();
	let throwWhenTorn = false;
	const pi = {
		on: (event: string, handler: OnHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		events: {
			on: (channel: string) => {
				records.busChannels.push(channel);
				return () => {};
			},
			emit: () => {},
		},
		registerMarkdownTransformer: () => {
			records.markdownTransformers += 1;
		},
		registerMessageRenderer: (type: string) => {
			records.messageRenderers.push(type);
		},
		registerEntryRenderer: (type: string) => {
			records.entryRenderers.push(type);
		},
		registerToolRenderer: () => {
			records.toolRenderers += 1;
		},
		registerTool: (tool: { name?: unknown }) => {
			records.tools.push(String(tool?.name));
		},
		registerCommand: (name: string) => {
			records.commands.push(name);
		},
		sendMessage: (message: unknown) => {
			records.sent.push(message);
		},
		appendEntry: () => {
			records.appended += 1;
		},
		getSettings: () => ({}),
		getAllTools: () => {
			if (options.getAllToolsThrows?.() === true || throwWhenTorn) throw new Error("torn down");
			return [];
		},
		exec: async () => ({ stdout: "", stderr: "", code: 1 }),
	} as unknown as ExtensionAPI;
	let loadCalls = 0;
	const h: Harness = {
		records,
		handlers,
		factory: () => {
			bytefly(pi, {
				mode: {
					load: () => {
						loadCalls += 1;
						return options.load === undefined ? Promise.reject(new Error("no module")) : options.load();
					},
				},
				defer: options.defer,
			});
		},
		last: (event) => {
			const list = handlers.get(event) ?? [];
			const handler = list.at(-1);
			if (handler === undefined) throw new Error(`no ${event} handler`);
			return handler;
		},
		loadCalls: () => loadCalls,
		setTorn: (value) => {
			throwWhenTorn = value;
		},
	};
	return h;
}

function tuiCtx(): ExtensionContext {
	return { mode: "tui", ui: { theme: plainTheme } } as unknown as ExtensionContext;
}

async function flush(): Promise<void> {
	for (let index = 0; index < 25; index++) await Promise.resolve();
}

const RESTORE_ENV = "PI_DISABLED_EXTENSIONS";

describe("the composition root", () => {
	test("registers every surface once at the factory and does no session work", () => {
		const h = harness({ load: async () => ({}) as ModeModule });
		h.factory();
		expect(h.records.markdownTransformers).toBe(1);
		expect(h.records.messageRenderers).toEqual(["my-pi-agent/notice"]);
		expect(h.records.entryRenderers).toEqual(["bytefly-separator"]);
		expect(h.records.toolRenderers).toBe(1);
		expect(h.records.commands).toEqual(["bytefly"]);
		expect(h.records.tools).toContain("project");
		expect(h.records.busChannels).toHaveLength(2);
		expect(h.records.sent).toEqual([]);
		expect(h.records.appended).toBe(0);
		expect(h.loadCalls()).toBe(1);
		for (const event of ["session_start", "session_tree", "session_shutdown", "agent_settled", "turn_start"]) {
			expect(h.handlers.get(event)?.length ?? 0).toBeGreaterThan(0);
		}
	});

	test("registers nothing when the extension is disabled through the environment", () => {
		const previous = process.env[RESTORE_ENV];
		process.env[RESTORE_ENV] = "bytefly";
		try {
			const h = harness({ load: async () => ({}) as ModeModule });
			h.factory();
			expect(h.records.markdownTransformers).toBe(0);
			expect(h.records.commands).toEqual([]);
			expect(h.records.messageRenderers).toEqual([]);
			expect(h.handlers.size).toBe(0);
			expect(h.loadCalls()).toBe(0);
		} finally {
			if (previous === undefined) delete process.env[RESTORE_ENV];
			else process.env[RESTORE_ENV] = previous;
		}
	});
});

interface ModeRecords {
	hosts: number;
	attaches: number;
	releases: number;
	clears: number;
	cancelled: number;
	reseat: {
		ui: unknown;
		factory: EditorFactory;
		alive: () => boolean;
		tornDown: () => boolean;
		defer: Defer;
	} | null;
}

function modeModule(records: ModeRecords): ModeModule {
	const host: ModeEditorHost = {
		options: { onToggle: () => {}, isPlanning: () => false, theme: () => plainTheme },
		bind: () => {},
		clear: () => {
			records.clears += 1;
		},
	};
	const handle: ModeKeyHandle = {
		factory: (() => ({})) as unknown as EditorFactory,
		release: () => {
			records.releases += 1;
		},
	};
	return {
		createModeEditorHost: () => {
			records.hosts += 1;
			return host;
		},
		attachModeKey: () => {
			records.attaches += 1;
			return handle;
		},
		reseatModeKey: (
			ui: unknown,
			factory: EditorFactory,
			alive: () => boolean,
			tornDown: () => boolean,
			defer: Defer,
		) => {
			records.reseat = { ui, factory, alive, tornDown, defer };
			return () => {
				records.cancelled += 1;
			};
		},
	} as unknown as ModeModule;
}

function freshRecords(): ModeRecords {
	return { hosts: 0, attaches: 0, releases: 0, clears: 0, cancelled: 0, reseat: null };
}

describe("the mode key lifecycle", () => {
	test("installs on a tui session, replaces and releases on a tree hop, and clears on shutdown", async () => {
		const records = freshRecords();
		const h = harness({ load: async () => modeModule(records) });
		h.factory();
		const start = h.last("session_start");
		const tree = h.last("session_tree");
		const shutdown = h.last("session_shutdown");
		const ctx = tuiCtx();

		await start({}, ctx);
		await flush();
		expect(records.hosts).toBe(1);
		expect(records.attaches).toBe(1);

		await tree({}, ctx);
		await flush();
		expect(records.attaches).toBe(2);
		expect(records.releases).toBe(1);

		const result = shutdown({ reason: "quit" }, ctx);
		expect(result).toBeUndefined();
		expect(records.clears).toBe(1);
		expect(records.releases).toBe(2);
		expect(records.reseat).toBeNull();
	});

	test("a non-tui session installs nothing and loads no module", async () => {
		const records = freshRecords();
		const h = harness({ load: async () => modeModule(records) });
		h.factory();
		const ctx = { mode: "rpc", ui: {} } as unknown as ExtensionContext;
		await h.last("session_start")({}, ctx);
		expect(h.loadCalls()).toBe(1);
		expect(records.attaches).toBe(0);
	});

	test("a replaced session re-seats through the defer seam and probes teardown once teardown starts", async () => {
		const records = freshRecords();
		const deferCalls: Array<() => void> = [];
		const defer: Defer = (fn) => {
			deferCalls.push(fn);
			return () => {};
		};
		const h = harness({ load: async () => modeModule(records), defer });
		h.factory();
		const ctx = tuiCtx();
		await h.last("session_start")({}, ctx);
		await flush();

		h.last("session_shutdown")({ reason: "new" }, ctx);
		const reseat = records.reseat;
		expect(reseat).not.toBeNull();
		expect(reseat?.defer).toBe(defer);
		expect(reseat?.alive()).toBe(true);
		expect(reseat?.tornDown()).toBe(false);
		h.setTorn(true);
		expect(reseat?.tornDown()).toBe(true);
		expect(records.clears).toBe(1);

		// A newer session cancels the pending re-seat.
		await h.last("session_start")({}, ctx);
		await flush();
		expect(records.cancelled).toBe(1);
	});

	test("a load that settles after its session was replaced attaches nothing", async () => {
		const records = freshRecords();
		let deliver: (module: ModeModule) => void = () => {};
		const pending = new Promise<ModeModule>((resolve) => {
			deliver = resolve;
		});
		const h = harness({ load: () => pending });
		h.factory();
		const ctx = tuiCtx();
		const started = h.last("session_start")({}, ctx);
		// The session goes away while the module is still loading.
		h.last("session_shutdown")({ reason: "new" }, ctx);
		deliver(modeModule(records));
		await started;
		await flush();
		expect(records.attaches).toBe(0);
	});
});
