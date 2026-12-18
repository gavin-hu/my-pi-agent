/**
 * The web e2e board fixture: one temp store, the shipped page server and fresh test-scoped pages.
 *
 * Every case gets its own board, its own server and its own pages; the test harness releases the
 * mounts, pages, stores and temp directories automatically.
 */

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext } from "@playwright/test";
import { CARDS_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/board/path.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { DEFAULT_WIP, MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import type { WaitingMail } from "@gavin-hu/pi-bytefly/lib/record/session/ledger.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { readTeam } from "@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts";
import { boardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { BOARD_BASE } from "@gavin-hu/pi-bytefly-team/extensions/team/card/page-pointer.ts";
import { type BoardWire, boardWire, buildView } from "@gavin-hu/pi-bytefly-team/extensions/team/card/view.ts";
import { createBoardServer } from "@gavin-hu/pi-bytefly-team/extensions/team/transport/server.ts";
import { type WatchDirs, defaultWatchDirs } from "@gavin-hu/pi-bytefly-team/extensions/team/transport/watch.ts";
import { type BoardPeriods, boardClientJs } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import { renderBoardPage } from "@gavin-hu/pi-bytefly-team/extensions/team/view/page.ts";
import { BoardPage } from "../pages/board.page.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { CORE, LEAD, seedWorkingBoard } from "./board-fixture.ts";
import { harness } from "./test.ts";

export { CORE, LEAD };

/** The fixed clock every seed and frame reads. */
export const NOW = 1_760_000_000_000;

/** The two sessions and the person the seeded records belong to. */
export const FLOW_OWNER: Actor = { id: "s-flow", label: "s-flow" };
export const PERSON = personActor();

/** The card titles the paired suites share. */
export const CARDS = {
	flow: "Export orders as CSV",
	backlog: "Invoice totals round the wrong way",
	working: "Billing webhook accepts orders",
	done: "Shipped change 1",
} as const;

/** The plan paths the seeded contracts name, one per card. */
export const FLOW_PLAN = "2026-10-26-1105-export-orders.md";
const WORKING_PLAN = "2026-10-26-1105-billing-webhook.md";

/** The contract the flow card is written against. */
export const FLOW_CONTRACT = {
	goal: "An export downloads every order as CSV",
	acceptance: "A reader downloads one row per order",
	scopeOut: "No scheduled exports",
	verify: "bun --version",
} as const;

/** The ids the seed returns for the cards a case drives. */
export interface SeedIds {
	flow: string;
	working: string;
	done: string;
}

/** What the page prints for the repository and the store it reads. */
export interface PageDisplay {
	repo?: string;
	root?: string;
	where?: string;
	home?: string;
}

/** The watch a served page runs: the product's own `fs.watch`, armed for the next turn of the loop. */
const PUSH_NEXT_TURN: WatchDirs = (dirs, onChange) =>
	defaultWatchDirs(dirs, onChange, {
		timer: (_ms, fire) => {
			let live = true;
			queueMicrotask(() => {
				if (live) fire();
			});
			return () => {
				live = false;
			};
		},
	});

/** The options one fixture page needs from its caller. */
export interface ServeTeamBoardOptions {
	store: BoardStore;
	now: () => number;
	display?: PageDisplay;
	roster?: (now: number) => RosterSession[];
	names?: ReadonlyMap<string, string>;
	waiting?: () => WaitingMail[];
	bus?: string;
	host?: string;
	periods?: BoardPeriods;
	retryMs?: number;
	watch?: WatchDirs;
}

/** One served page: its loopback URL and its close. */
export interface ServedTeamBoard {
	url: string;
	close: () => Promise<void>;
}

/** Serve the shipped team board page over `store`, with the full snapshot wiring `/board` uses. */
export async function serveTeamBoard(options: ServeTeamBoardOptions): Promise<ServedTeamBoard> {
	const { store, now, display = {}, roster, waiting, bus, host, retryMs, periods, names, watch } = options;
	const repo = display.repo ?? store.name();
	const root = display.root ?? store.root();
	const view = async (): Promise<BoardWire> => {
		const at = now();
		const { cards, skipped, bytes } = await store.scan();
		const team = bus === undefined ? undefined : await readTeam(bus, host === undefined ? {} : { host });
		const read = team?.roster ?? (roster === undefined ? undefined : roster(at));
		const sessions =
			read === undefined
				? undefined
				: read.map((row) => {
						const name = names?.get(row.label) ?? (row.details === undefined ? row.label : undefined);
						return name === undefined ? row : { ...row, name };
					});
		const queue =
			team?.waiting ?? (waiting === undefined ? undefined : { messages: waiting(), replies: new Set<string>() });
		const { readSeat } = await import("@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts");
		const lease = await readSeat(store.dir).catch(() => undefined);
		const seat = lease?.kind === "lease" && lease.lease.leaseUntil > at ? lease.lease.holder.id : undefined;
		return boardWire(
			buildView({
				cards,
				now: at,
				...(sessions === undefined ? {} : { roster: sessions }),
				...(team?.hosts === undefined ? {} : { hosts: team.hosts }),
				...(host === undefined ? {} : { host }),
				...(queue === undefined ? {} : { queue }),
				...(seat === undefined ? {} : { seat }),
				bytes,
				skipped,
				repo,
				root,
				where: display.where ?? store.where(),
				...(display.home === undefined ? {} : { home: display.home }),
			}),
		);
	};
	const servedMount = harness().mount;
	const started = await createBoardServer({
		mount: (spec) => servedMount(spec),
		session: "web-e2e",
		dirs: [join(store.dir, CARDS_DIR_NAME)],
		page: async (tab) =>
			renderBoardPage({
				view: tab,
				base: BOARD_BASE,
				repo,
				root,
				where: display.where ?? store.where(),
			}),
		script: boardClientJs(periods),
		...(retryMs === undefined ? {} : { retryMs }),
		watch: watch ?? PUSH_NEXT_TURN,
		view,
	});
	if (started.kind === "refused") throw new Error(started.reason);
	const server = started.server;
	let closed = false;
	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		await server.close().catch(() => undefined);
	};
	harness().register(close);
	return {
		url: server.url,
		close,
	};
}

/** Wait until the page's first frame has landed. */
export async function landed(page: {
	waitForFunction: (fn: () => boolean, arg?: unknown, options?: object) => Promise<unknown>;
}): Promise<void> {
	await page.waitForFunction(
		() =>
			(
				globalThis as unknown as {
					document: { getElementById(id: string): { hasAttribute(n: string): boolean } | null };
				}
			).document
				.getElementById("board-lanes")
				?.hasAttribute("data-skeleton") === false,
		undefined,
		{ timeout: 10_000 },
	);
}

/** Apply one store write, throwing on a refusal so a broken fixture is loud. */
async function apply(
	store: BoardStore,
	id: string,
	op: Parameters<BoardStore["mutate"]>[1],
	actor: Actor,
	now: number,
): Promise<void> {
	const result = await store.mutate(id, op, actor, now);
	if (!result.ok) throw new Error(`seeding #${id}: ${result.error}`);
}

/** Walk one card to done through the shipped gates, the way a session would. */
async function seedDone(store: BoardStore, id: string, owner: Actor, now: number): Promise<void> {
	const plan = `2026-10-26-1105-shipped-${id}.md`;
	await apply(store, id, { kind: "claim" }, owner, now + 1);
	const contract = { artifact: { record: plan }, ...FLOW_CONTRACT };
	await apply(store, id, { kind: "contract", ...contract }, owner, now + 2);
	await apply(store, id, { kind: "present", sign: "approve", artifact: { record: plan } }, owner, now + 3);
	await apply(store, id, { kind: "approve", artifact: { record: plan } }, PERSON, now + 4);
	await apply(
		store,
		id,
		{ kind: "present", sign: "review", verified: { cmd: FLOW_CONTRACT.verify, exit: 0, at: now + 5 } },
		owner,
		now + 5,
	);
	await apply(store, id, { kind: "review" }, PERSON, now + 6);
	await apply(
		store,
		id,
		{
			kind: "move",
			lane: "done",
			artifact: { record: plan },
			landed: { landing: { sha: "9a7d2e00000000000000000000000000000000000" } },
		},
		owner,
		now + 7,
	);
}

/**
 * Seed the paired board: two backlog cards, one executing card carrying its contract and
 * approval, and two finished cards, all at the fixed clock.
 */
export async function seedBoard(store: BoardStore, now: number): Promise<SeedIds> {
	const flowCard = await store.create({ title: CARDS.flow, paths: ["src/reports"] }, LEAD, now - 300_000);
	await store.create({ title: CARDS.backlog, paths: ["src/billing/totals"] }, LEAD, now - 240_000);

	const working = await store.create(
		{
			title: CARDS.working,
			paths: ["src/billing", "src/api"],
			note: "routes wired",
			priority: "high",
			type: "feature",
			breaking: true,
		},
		LEAD,
		now - 180_000,
	);
	await apply(store, working.id, { kind: "claim" }, CORE, now - 179_000);
	await apply(
		store,
		working.id,
		{
			kind: "contract",
			artifact: { record: WORKING_PLAN },
			goal: "A webhook order is stored once",
			acceptance: "A retried delivery leaves one order",
			scopeOut: "No refunds",
			verify: FLOW_CONTRACT.verify,
		},
		CORE,
		now - 178_500,
	);
	await apply(
		store,
		working.id,
		{ kind: "present", sign: "approve", artifact: { record: WORKING_PLAN } },
		CORE,
		now - 178_000,
	);
	await apply(store, working.id, { kind: "approve", artifact: { record: WORKING_PLAN } }, PERSON, now - 177_000);
	await apply(store, working.id, { kind: "note", text: "no retries yet" }, CORE, now - 176_000);

	let doneId = "";
	for (let index = 1; index <= 2; index += 1) {
		const startedAt = now - 150_000 + index * 1000;
		const done = await store.create({ title: `Shipped change ${index}`, paths: ["src/old"] }, LEAD, startedAt);
		await seedDone(store, done.id, LEAD, startedAt);
		if (index === 1) doneId = done.id;
	}
	return { flow: flowCard.id, working: working.id, done: doneId };
}

/** One per-case board session: its store, its server, its page, and the close that cleans all of it. */
export interface BoardSession {
	store: BoardStore;
	directory: string;
	ids: SeedIds;
	page: BoardPage;
	context: BrowserContext;
	/** The fixed clock's current reading. */
	now: () => number;
	/** Advance the fixed clock, and return the new reading. */
	tick: (ms?: number) => number;
	/** Apply a shipped store gate and tick the fixed clock forward. */
	mutate: (id: string, op: Parameters<BoardStore["mutate"]>[1], actor: Actor, now?: number) => Promise<void>;
	close: () => Promise<void>;
}

/** One per-case team board session with the full fixture surface the team suites drive. */
export interface TeamBoardSession {
	store: BoardStore;
	directory: string;
	url: string;
	page: BoardPage;
	context: BrowserContext;
	now: () => number;
	tick: (ms?: number) => number;
	mutate: (id: string, op: Parameters<BoardStore["mutate"]>[1], actor: Actor, now?: number) => Promise<void>;
	/** Reload the page and wait for its first frame, the per-case reset the old suites got from reuse(). */
	reload: () => Promise<void>;
	/** Stop the board server, dropping every open stream while leaving the page and store in place. */
	stop: () => Promise<void>;
	/** Open a fresh tab at `url` (default: this session's board), tracked and closed with the session. */
	tab: (url?: string) => Promise<BoardPage>;
	close: () => Promise<void>;
}

/** The options a team board session takes; omitted describes the plain working board. */
export interface TeamBoardOptions {
	seed?: (store: BoardStore, now: number) => Promise<void>;
	now?: () => number;
	display?: PageDisplay;
	roster?: (now: number) => RosterSession[];
	names?: ReadonlyMap<string, string>;
	waiting?: () => WaitingMail[];
	bus?: string;
	host?: string;
	periods?: BoardPeriods;
	retryMs?: number;
	watch?: WatchDirs;
}

/** Open one fresh board the team suites drive, with the working seed by default. */
export async function openTeamBoard(options: TeamBoardOptions = {}): Promise<TeamBoardSession> {
	const bound = harness();
	const directory = mkdtempSync(join(tmpdir(), "web-e2e-"));
	const removeDirectory = () => rmSync(directory, { recursive: true, force: true });
	bound.register(removeDirectory);
	mkdirSync(join(directory, "board"), { recursive: true });
	const now = options.now ?? (() => NOW);
	const store = createStore(join(directory, "board"), {
		root: options.display?.root ?? "/Users/someone/my-pi-agent",
		key: "e2e",
		config: boardConfig({ wip: { perOwner: MAX_WIP, plan: MAX_WIP, execute: MAX_WIP } }),
	});
	try {
		await store.ensure();
		await (options.seed ?? seedWorkingBoard)(store, now());
		const served = await serveTeamBoard({
			store,
			now,
			...(options.display === undefined ? {} : { display: options.display }),
			...(options.roster === undefined ? {} : { roster: options.roster }),
			...(options.names === undefined ? {} : { names: options.names }),
			...(options.waiting === undefined ? {} : { waiting: options.waiting }),
			...(options.bus === undefined ? {} : { bus: options.bus }),
			...(options.host === undefined ? {} : { host: options.host }),
			...(options.periods === undefined ? {} : { periods: options.periods }),
			...(options.retryMs === undefined ? {} : { retryMs: options.retryMs }),
			...(options.watch === undefined ? {} : { watch: options.watch }),
		});
		const pages: BoardPage[] = [];
		const openAt = async (url: string): Promise<{ context: BrowserContext; page: BoardPage }> => {
			const page = await bound.newPage({ viewport: VIEWPORT, reducedMotion: "reduce" });
			const boardPage = new BoardPage(page);
			pages.push(boardPage);
			await boardPage.goto(url);
			await landed(boardPage.page);
			return { context: bound.context, page: boardPage };
		};
		const first = await openAt(served.url);
		let clock = now();
		let closed = false;
		const close = async (): Promise<void> => {
			if (closed) return;
			closed = true;
			for (const page of pages) await page.page.close().catch(() => undefined);
			await served.close().catch(() => undefined);
			removeDirectory();
		};
		bound.register(close);
		return {
			store,
			directory,
			url: served.url,
			page: first.page,
			context: first.context,
			now: () => clock,
			tick: (ms = 1000) => {
				clock += ms;
				return clock;
			},
			mutate: async (id, op, actor, at) => {
				const when = at ?? (clock += 1000);
				const result = await store.mutate(id, op, actor, when);
				if (!result.ok) throw new Error(`mutating #${id}: ${result.error}`);
			},
			reload: async () => {
				await first.page.page.reload({ waitUntil: "load" });
				await landed(first.page.page);
			},
			stop: async () => {
				await served.close().catch(() => undefined);
			},
			tab: async (url) => (await openAt(url ?? served.url)).page,
			close,
		};
	} catch (error) {
		removeDirectory();
		throw error;
	}
}

/** Build one isolated board, serve its shipped page over loopback, and open a fresh test page. */
export async function openBoardSession(): Promise<BoardSession> {
	const bound = harness();
	const directory = mkdtempSync(join(tmpdir(), "web-e2e-"));
	const removeDirectory = () => rmSync(directory, { recursive: true, force: true });
	bound.register(removeDirectory);
	mkdirSync(join(directory, "board"), { recursive: true });
	const store = createStore(join(directory, "board"), {
		root: "/Users/someone/my-pi-agent",
		key: "e2e",
		config: boardConfig({ wip: { ...DEFAULT_WIP, perOwner: MAX_WIP } }),
	});
	try {
		await store.ensure();
		const ids = await seedBoard(store, NOW);
		let clock = NOW + 10_000;
		const served = await serveTeamBoard({
			store,
			now: () => clock,
			display: { repo: store.name(), root: store.root(), where: store.where() },
		});
		const page = await bound.newPage({ viewport: VIEWPORT, reducedMotion: "reduce" });
		const pageObject = new BoardPage(page);
		await pageObject.goto(served.url);
		await landed(pageObject.page);
		let closed = false;
		const close = async (): Promise<void> => {
			if (closed) return;
			closed = true;
			await pageObject.page.close().catch(() => undefined);
			await served.close().catch(() => undefined);
			removeDirectory();
		};
		bound.register(close);
		return {
			store,
			directory,
			ids,
			page: pageObject,
			context: bound.context,
			now: () => clock,
			tick: (ms = 1000) => {
				clock += ms;
				return clock;
			},
			mutate: async (id, op, actor, at) => {
				const when = at ?? (clock += 1000);
				const result = await store.mutate(id, op, actor, when);
				if (!result.ok) throw new Error(`mutating #${id}: ${result.error}`);
			},
			close,
		};
	} catch (error) {
		removeDirectory();
		throw error;
	}
}
