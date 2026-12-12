/**
 * Fixture for bytefly's footer suite.
 *
 * A context double the footer installs over, the two lines its factory renders,
 * and the snapshot the renderer reads — so a footer test asserts on a frame
 * rather than on a real session. The register harness lives here too: a suite that
 * installs a real footer to watch what it posts, where a copy of
 * `withRegisteredFooter` in each suite is the body `test/shared-helpers.test.ts` fails.
 *
 * Value-only: every recorder is created per call.
 */

import type { FooterData } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/types.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SUBAGENT_FINISHED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { PricedUsage, StatusSnapshot } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/types.ts";
import { registerFooter } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/register.ts";
import { withAgentDir } from "../env.ts";
import { emit, fakeTheme, makeFakePi } from "../fakes.ts";

interface FooterCtxOptions {
	mode?: string;
	cwd?: string;
	home?: string;
	branch?: string | null;
	entries?: unknown[];
	statuses?: Array<[string, string]>;
	model?: any;
	thinkingLevel?: string | null;
	sessionName?: string;
	context?: { tokens: number | null; contextWindow: number; percent: number | null } | undefined;
	providerCount?: number;
	leafId?: string;
	/** Whether the project is trusted; the panel command reads it. */
	trusted?: boolean;
}

interface FakeFooterCtx {
	ctx: any;
	footerData: any;
	footers: any[];
	headers: any[];
	statuses: Map<string, string>;
	/** Messages passed to `ui.setWorkingMessage`, in order. */
	workingMessages: Array<string | undefined>;
	/** Swap the entries and move the leaf, so the next frame prices a different branch. */
	setBranch(entries: unknown[], leafId?: string): void;
}

/** Minimal `ExtensionContext` double for footer install tests. */
export function fakeFooterCtx(options: FooterCtxOptions = {}): FakeFooterCtx {
	const footers: any[] = [];
	const headers: any[] = [];
	const workingMessages: Array<string | undefined> = [];
	const statuses = new Map<string, string>(options.statuses ?? []);
	const widgets = new Map<string, unknown>();
	const cwd = options.cwd ?? "/home/u/repo/project";
	// Mutable, because a session tree is: a case that checks what a settle does after
	// the leaf moved has to be able to move it, and the memo prices on that leaf.
	let entries = options.entries ?? [];
	let leafId = options.leafId ?? "leaf";
	let branches = 0;

	const footerData = {
		getGitBranch: () => (options.branch === undefined ? "main" : options.branch),
		getExtensionStatuses: () => statuses,
		getAvailableProviderCount: () => options.providerCount ?? 1,
		onBranchChange: () => () => {},
	};

	const ctx: any = {
		mode: options.mode ?? "tui",
		cwd,
		isProjectTrusted: () => options.trusted ?? true,
		model:
			options.model === undefined
				? { id: "opus-4.5", provider: "anthropic", contextWindow: 200000, reasoning: true }
				: options.model,
		thinkingLevel: options.thinkingLevel === undefined ? "high" : options.thinkingLevel,
		getContextUsage: () => options.context,
		sessionManager: {
			getEntries: () => entries,
			getBranch: () => entries,
			getSessionId: () => "sess",
			getLeafId: () => leafId,
			getSessionName: () => options.sessionName,
			getCwd: () => cwd,
		},
		ui: {
			theme: fakeTheme,
			setFooter: (factory: any) => footers.push(factory),
			setHeader: (factory: any) => headers.push(factory),
			// A session start is a session start whatever a case is watching, so the rails a
			// start installs land here: nothing in this fixture draws one, and a host without the
			// slot would be a host Pi does not ship.
			setWidget: (key: string, content: unknown) => {
				widgets.set(key, content);
			},
			setWorkingMessage: (message?: string) => workingMessages.push(message),
			notify: () => {},
		},
	};

	const setBranch = (next: unknown[], leaf?: string): void => {
		entries = next;
		leafId = leaf ?? `leaf-${(branches += 1)}`;
	};

	return { ctx, footerData, footers, headers, statuses, workingMessages, setBranch };
}

/** The one host call the bar makes: a repaint, which a case counts. */
interface FooterTui {
	requestRender(): void;
}

/** Render a footer factory into its two lines, on a host that counts the frames it is asked for. */
function renderFooter(
	factory: any,
	footerData: any,
	width = 100,
	tui: FooterTui = { requestRender: () => {} },
): string[] {
	const component = factory(tui, fakeTheme, footerData);
	return component.render(width);
}

/**
 * The session totals a snapshot carries: zeroed, with what the pricer adds.
 *
 * A case that only cares about one number overrides it and gets the rest for free —
 * `unpriced` and `unpricedModels` are part of the shape, not an optional extra.
 */
/** One usage record with its five counters stated: the double the record and snapshot suites share. */
export function usageEntry(
	input: number,
	output: number,
	cacheRead: number,
	cacheWrite: number,
	total: number,
): { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { total: number } } {
	return { input, output, cacheRead, cacheWrite, cost: { total } };
}

export function usageOf(overrides: Partial<PricedUsage> = {}): PricedUsage {
	return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0, unpricedModels: [], ...overrides };
}

/**
 * Every form a segment can take, widest first.
 *
 * A segment carries its widest form and the steps below it; a case that reads the ladder reads this
 * rather than reaching into `shifts` at each call site, so one shape change is one edit here.
 */
export function formsOf(segment: { text: string; shifts: readonly { text: string }[] } | null | undefined): string[] {
	if (!segment) return [];
	return [segment.text, ...segment.shifts.map((shift) => shift.text)];
}

/** A snapshot with every field populated. */
export function fullSnapshot(overrides: Partial<StatusSnapshot> = {}): StatusSnapshot {
	return {
		teammateName: null,
		cwd: "/home/u/repo/project",
		home: "/home/u",
		mail: 0,
		tracking: null,
		branch: "main",
		statuses: new Map([
			[STATUS_KEYS.planMode, `${GLYPHS.plan} plan`],
			[STATUS_KEYS.worktree, `${GLYPHS.worktree} smoke`],
		]),
		model: { id: "opus-4.5", provider: "anthropic", reasoning: true },
		thinkingLevel: "high",
		context: { tokens: 124000, contextWindow: 200000, percent: 62 },
		usage: usageOf({ input: 42000, output: 8000, cacheRead: 96000, cost: 0.31 }),
		currency: { code: "USD", decimals: 2 },
		cacheHitRate: 87,
		providerCount: 1,
		delegation: { runs: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } },
		...overrides,
	};
}

/** Write a config file, creating its directory: the loader reads the same path. */
export function writeConfig(dir: string, name: string, value: unknown): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, name), JSON.stringify(value));
}

/** An assistant call the footer prices from its own tokens or Pi's recorded amount. */
function assistantCall(cost: number): unknown {
	return {
		type: "message",
		timestamp: "2026-01-05T03:00:00.000Z",
		message: {
			role: "assistant",
			provider: "anthropic",
			model: "opus-4.5",
			usage: { input: 1_000, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: cost } },
		},
	};
}

/** A real footer install: the events Pi emits, and what it posted and rendered. */
interface FooterHarness {
	pi: any;
	ctx: any;
	footerData: any;
	footers: any[];
	messages: Array<{ message: any }>;
	bodies: string[];
	start(): Promise<void>;
	tree(): Promise<void>;
	settle(): Promise<void>;
	stop(): Promise<void>;
	render(): string[];
	/** How many frames the bar asked the host for since it was installed. */
	frames(): number;
	/** Run the arm the bar set for its re-read, and let the read settle. */
	tick(): Promise<void>;
	/** Price a different branch: the entries swap and the leaf moves. */
	setBranch(entries: unknown[]): void;
	subagent(event: unknown): void;
}

interface FooterHarnessOptions {
	cost?: number;
	entries?: unknown[];
	mode?: string;
	/** The team's word the bar reads; absent is no team at all, so a case supplies what it draws. */
	readName?: (ctx: any) => Promise<string | null>;
	/** The home a path shortens against; absent is a fixture home, so a cell is stable across machines. */
	home?: string;
	/** The branch's distance from its upstream; absent is a branch nothing tracks. */
	readTracking?: (cwd: string) => Promise<{ ahead: number; behind: number } | undefined>;
	/** The repeat timer the bar arms; absent is recorded, so a case runs it instead of waiting. */
	interval?: (ms: number, run: () => void) => () => void;
}

/**
 * Install the shipped footer over a fake Pi, and hand the case what it did.
 *
 * The agent dir is a scratch one per call, because the install reads the config a case
 * writes and the ledger is the extension's own state: a shared directory would let one
 * case's rates price another's spend.
 */
export async function withRegisteredFooter(
	price: Record<string, unknown> | undefined,
	fn: (h: FooterHarness) => Promise<void>,
	options: FooterHarnessOptions = {},
): Promise<void> {
	await withAgentDir(async (agentDir) => {
		// The bar loads its tracking reader by `import()` on the first install, so the module is warmed
		// here: the load is then a microtask and `settleRead` is enough to wait.
		await import("@gavin-hu/pi-bytefly/extensions/bytefly/footer/tracking.ts");
		if (price) writeConfig(agentDir, "bytefly.json", { price });
		const { pi } = makeFakePi();
		const messages: Array<{ message: any }> = [];
		pi.sendMessage = (message: any) => messages.push({ message });
		const bodies: string[] = [];
		let frames = 0;
		// The bar reaches the host only to ask for a frame, so a count is what "drawn now" means.
		const tui: FooterTui = { requestRender: () => (frames += 1) };
		const { ctx, footerData, footers, setBranch } = fakeFooterCtx({
			mode: options.mode ?? "tui",
			entries: options.entries ?? [assistantCall(options.cost ?? 0.6)],
		});

		// The re-read is recorded rather than scheduled: a case drives it, so none waits two seconds.
		let armed: (() => void) | undefined;
		const interval =
			options.interval ??
			((_ms: number, run: () => void) => {
				armed = run;
				return () => {
					armed = undefined;
				};
			});
		registerFooter(pi, {
			notify: (body) => bodies.push(body),
			// No roster by default: a suite that draws a chip supplies the word its row carries.
			readName: options.readName ?? (async () => null),
			// A fixture home, so the path cell's spelling is the same on every machine.
			readHome: () => options.home ?? "/home/u",
			// And no upstream: the branch chip draws alone unless a case tracks one.
			readTracking: options.readTracking ?? (async () => undefined),
			interval,
		});

		await fn({
			pi,
			ctx,
			footerData,
			footers,
			messages,
			bodies,
			start: async () => {
				await emit(pi, "session_start", { reason: "startup" }, ctx);
				// The install reads its name asynchronously; a case that renders straight after asks for
				// the frame that read produced.
				await settleRead();
			},
			tree: async () => {
				await emit(pi, "session_tree", {}, ctx);
				await settleRead();
			},
			settle: () => emit(pi, "agent_settled", { aborted: false }, ctx),
			stop: () => emit(pi, "session_shutdown", { reason: "quit" }, ctx),
			render: () => renderFooter(footers.at(-1), footerData, 100, tui),
			frames: () => frames,
			tick: async () => {
				armed?.();
				await settleRead();
			},
			setBranch,
			subagent: (event) => pi.events.emit(SUBAGENT_FINISHED_CHANNEL, event),
		});
		// The bar publishes its height into the process's dock registry, which outlives this fake
		// session: a case that never shuts down would leave two rows registered for every later suite
		// in the same process. Dropping the bar's own key here is what makes teardown independent of
		// whether the asynchronous install had landed yet.
		await dropFooterChrome();
	}, "bytefly-footer-agent-");
}

/**
 * Drop the bar's registration from the process's dock registry.
 *
 * `lib/surface/tui/dock.ts` keeps one registry per process by design, so a fixture that installs a
 * footer owes the next suite in that process an empty one; registering and clearing the bar's own
 * owner key deletes the entry whatever order the install and the teardown ran in.
 */
async function dropFooterChrome(): Promise<void> {
	const { registerChromeBelow } = await import("@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts");
	registerChromeBelow("bytefly.footer", 0)();
}

/** Let the bar's asynchronous reads settle: a handful of microtasks, never a clock. */
export async function settleRead(): Promise<void> {
	for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

/** `price` configured for dollars. */
export const usdPrice = (): Record<string, unknown> => ({ currency: { code: "USD" } });

/**
 * The footer data the snapshot reader's cases read: a branch, two statuses, and two providers.
 *
 * The values are what those cases assert on, so they live with the fixture rather than in one
 * `describe`'s closure.
 */
export const readerFooterData: FooterData = {
	getGitBranch: () => "main",
	getExtensionStatuses: () => new Map([["worktree", "⑂ smoke"]]),
	getAvailableProviderCount: () => 2,
	onBranchChange: () => () => {},
};
