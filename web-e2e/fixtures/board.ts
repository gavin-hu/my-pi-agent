/**
 * The web e2e board fixture: one worker-persistent board mount, one roomy store directory reset
 * in place per test, and test-scoped pages whose frames the fixture pushes directly.
 *
 * Every case gets a freshly seeded board over the same worker store directory and mount; a write
 * made through the session's store proxy or helpers pushes the new snapshot into every open tab
 * through the shared stream stub, and a raw filesystem write calls `sync()`.
 */

import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import type { Actor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/sign.ts";
import { DEFAULT_WIP, MAX_WIP } from "@gavin-hu/pi-bytefly-team/extensions/team/board/settings.ts";
import type { WaitingMail } from "@gavin-hu/pi-bytefly-team/extensions/team/session/ledger.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly-team/extensions/team/session/roster.ts";
import { readTeam } from "@gavin-hu/pi-bytefly-team/extensions/team/session/roster-read.ts";
import { boardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { BOARD_BASE } from "@gavin-hu/pi-bytefly-team/extensions/team/card/page-pointer.ts";
import { type BoardWire, boardWire, buildView } from "@gavin-hu/pi-bytefly-team/extensions/team/card/view.ts";
import { createBoardServer } from "@gavin-hu/pi-bytefly-team/extensions/team/transport/server.ts";
import { BOARD_DESK_JS, boardClientJs } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import { renderBoardPage } from "@gavin-hu/pi-bytefly-team/extensions/team/view/page.ts";
import { BOARD_CSS } from "@gavin-hu/pi-bytefly-team/extensions/team/view/styles.ts";
import { BoardPage } from "../pages/board.page.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { CORE, LEAD, seedWorkingBoard } from "./board-fixture.ts";
import { onFixtureChange } from "./notify.ts";
import { dropStreams, pushToPages } from "./stream.ts";
import { expect, harness } from "./test.ts";

export { CORE, LEAD };

/** The fixed clock every seed and frame reads. */
export const NOW = 1_760_000_000_000;

/** How far the browser's clock sits past the fixture's stamps, so an age reads as the tests expect. */
const CLOCK_AHEAD_MS = 400 * 24 * 60 * 60 * 1000;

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

/** The state one test's board fixture holds over the worker mount. */
interface BoardActive {
	store: BoardStore;
	now: () => number;
	display: PageDisplay;
	roster?: (now: number) => RosterSession[];
	names?: ReadonlyMap<string, string>;
	waiting?: () => WaitingMail[];
	bus?: string;
	host?: string;
	pages: Set<Page>;
}

/** One worker's board mount and the slot its current test owns. */
interface BoardSlot {
	readonly root: string;
	readonly url: string;
	active?: BoardActive;
	sync(): Promise<void>;
	reset(): Promise<void>;
}

function clearDir(dir: string): void {
	let entries: string[] = [];
	try {
		entries = readdirSync(dir);
	} catch {
		return;
	}
	for (const entry of entries) rmSync(join(dir, entry), { recursive: true, force: true });
}

/** Read the whole snapshot the shipped page draws, for the active test. */
async function viewWire(active: BoardActive): Promise<BoardWire> {
	const at = active.now();
	const { cards, skipped, bytes } = await active.store.scan();
	const team =
		active.bus === undefined
			? undefined
			: await readTeam(active.bus, active.host === undefined ? {} : { host: active.host });
	const read = team?.roster ?? (active.roster === undefined ? undefined : active.roster(at));
	const sessions =
		read === undefined
			? undefined
			: read.map((row) => {
					const name = active.names?.get(row.label) ?? (row.details === undefined ? row.label : undefined);
					return name === undefined ? row : { ...row, name };
				});
	const queue =
		team?.waiting ??
		(active.waiting === undefined ? undefined : { messages: active.waiting(), replies: new Set<string>() });
	const { readSeat } = await import("@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts");
	const lease = await readSeat(active.store.dir).catch(() => undefined);
	const seat = lease?.kind === "lease" && lease.lease.leaseUntil > at ? lease.lease.holder.id : undefined;
	return boardWire(
		buildView({
			cards,
			now: at,
			...(sessions === undefined ? {} : { roster: sessions }),
			...(team?.hosts === undefined ? {} : { hosts: team.hosts }),
			...(active.host === undefined ? {} : { host: active.host }),
			...(queue === undefined ? {} : { queue }),
			...(seat === undefined ? {} : { seat }),
			bytes,
			skipped,
			repo: active.display.repo ?? active.store.name(),
			root: active.display.root ?? active.store.root(),
			where: active.display.where ?? active.store.where(),
			...(active.display.home === undefined ? {} : { home: active.display.home }),
		}),
	);
}

/** Create (once per worker) the board mount every board/team test shares. */
async function boardSlot(): Promise<BoardSlot> {
	const app = harness().app;
	return app.slot<BoardSlot>("board", async () => {
		const root = app.root("board");
		let queue: Promise<void> = Promise.resolve();
		const slot: BoardSlot = {
			root,
			url: "",
			async sync() {
				queue = queue.then(
					async () => {
						const current = slot.active;
						if (current === undefined) return;
						const wire = await viewWire(current);
						await pushToPages(current.pages, wire);
					},
					() => undefined,
				);
				await queue;
			},
			async reset() {
				await queue.catch(() => undefined);
				slot.active = undefined;
				clearDir(join(root, "board"));
			},
		};
		const started = await createBoardServer({
			mount: app.mount,
			session: "web-e2e",
			dirs: [],
			interval: () => () => {},
			page: async (tab, snapshot) => {
				const current = slot.active;
				if (current === undefined) return "";
				return renderBoardPage(
					{
						view: tab,
						base: BOARD_BASE,
						repo: current.display.repo ?? current.store.name(),
						root: current.display.root ?? current.store.root(),
						where: current.display.where ?? current.store.where(),
					},
					snapshot,
				);
			},
			script: boardClientJs(),
			css: BOARD_CSS,
			deskScript: BOARD_DESK_JS,
			view: async () => {
				const current = slot.active;
				if (current === undefined) throw new Error("no active board test");
				return viewWire(current);
			},
		});
		if (started.kind === "refused") throw new Error(started.reason);
		const server = started.server;
		// `createBoardServer` already holds the prefix on the worker mount; keep its minted URL.
		Object.assign(slot, { url: server.url });
		app.onReset(() => slot.reset());
		app.onTeardown(() => server.close());
		onFixtureChange(() => slot.sync());
		return slot;
	});
}

/** The store a session exposes: every `create`/`mutate` pushes the frame it owes. */
function proxiedStore(store: BoardStore, sync: () => Promise<void>): BoardStore {
	return new Proxy(store, {
		get(target, prop, receiver) {
			if (prop === "create") {
				return async (input: Parameters<BoardStore["create"]>[0], actor: Actor, now: number) => {
					const card = await target.create(input, actor, now);
					await sync();
					return card;
				};
			}
			if (prop === "mutate") {
				return async (id: string, op: Parameters<BoardStore["mutate"]>[1], actor: Actor, now: number) => {
					const result = await target.mutate(id, op, actor, now);
					await sync();
					return result;
				};
			}
			const value = Reflect.get(target, prop, receiver);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
}

/** Wait until the page's first frame has landed. */
export async function landed(page: Page): Promise<void> {
	await expect(page.locator("#board-lanes .board-lane[data-lane]")).toHaveCount(5, { timeout: 10_000 });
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

/** One per-case board session: its store, its page, and the sync that pushes a raw write. */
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
	/** Push the current snapshot after a raw filesystem or bus write. */
	sync: () => Promise<void>;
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
	/** Push the current snapshot after a raw filesystem or bus write. */
	sync: () => Promise<void>;
	/** Reload the page and wait for its first frame, the per-case reset the old suites got from reuse(). */
	reload: () => Promise<void>;
	/** Drop every open stream, leaving the page and store in place. */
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
	/** The viewport the session's page opens at; absent keeps the suite's shared viewport. */
	viewport?: { readonly width: number; readonly height: number };
	/** The pixel ratio the session's page opens at; absent keeps Playwright's 1x. */
	dpr?: number;
	/** Skip the fixture's own first stream push so a case can assert the island paint. */
	deferInitialFrame?: boolean;
	roster?: (now: number) => RosterSession[];
	names?: ReadonlyMap<string, string>;
	waiting?: () => WaitingMail[];
	bus?: string;
	host?: string;
}

/** Open one fresh board the team suites drive, with the working seed by default. */
export async function openTeamBoard(options: TeamBoardOptions = {}): Promise<TeamBoardSession> {
	const bound = harness();
	const slot = await boardSlot();
	await slot.reset();
	const directory = join(slot.root, "board");
	mkdirSync(directory, { recursive: true });
	const now = options.now ?? (() => NOW);
	const storeDir = join(directory, "store");
	mkdirSync(storeDir, { recursive: true });
	const raw = createStore(storeDir, {
		root: options.display?.root ?? "/Users/someone/my-pi-agent",
		key: "e2e",
		config: boardConfig({ wip: { perOwner: MAX_WIP, plan: MAX_WIP, execute: MAX_WIP } }),
	});
	await raw.ensure();
	await (options.seed ?? seedWorkingBoard)(raw, now());
	const pages = new Set<Page>();
	const active: BoardActive = {
		store: raw,
		now,
		display: options.display ?? {},
		...(options.roster === undefined ? {} : { roster: options.roster }),
		...(options.names === undefined ? {} : { names: options.names }),
		...(options.waiting === undefined ? {} : { waiting: options.waiting }),
		...(options.bus === undefined ? {} : { bus: options.bus }),
		...(options.host === undefined ? {} : { host: options.host }),
		pages,
	};
	slot.active = active;
	const url = slot.url;
	const clockOrigin = now() + CLOCK_AHEAD_MS;
	const pausedAt = clockOrigin + 60_000;
	const openAt = async (address: string): Promise<{ context: BrowserContext; page: BoardPage }> => {
		const page = await bound.newPage(
			{
				viewport: options.viewport ?? VIEWPORT,
				reducedMotion: "reduce",
				...(options.dpr === undefined ? {} : { deviceScaleFactor: options.dpr }),
			},
			{ clockTime: clockOrigin },
		);
		const boardPage = new BoardPage(page);
		pages.add(page);
		page.on("close", () => pages.delete(page));
		await boardPage.goto(address);
		if (options.deferInitialFrame !== true) await pushToPages([page], await viewWire(active));
		await landed(page);
		await page.clock.pauseAt(pausedAt);
		return { context: bound.context, page: boardPage };
	};
	const first = await openAt(url);
	let clock = now();
	let closed = false;
	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		for (const page of [...pages]) await page.close().catch(() => undefined);
		pages.clear();
		if (slot.active === active) slot.active = undefined;
	};
	return {
		store: proxiedStore(raw, slot.sync),
		directory: storeDir,
		url,
		page: first.page,
		context: first.context,
		now: () => clock,
		tick: (ms = 1000) => {
			clock += ms;
			return clock;
		},
		mutate: async (id, op, actor, at) => {
			const when = at ?? (clock += 1000);
			const result = await raw.mutate(id, op, actor, when);
			if (!result.ok) throw new Error(`mutating #${id}: ${result.error}`);
			await slot.sync();
		},
		sync: () => slot.sync(),
		reload: async () => {
			const page = first.page.page;
			await page.reload({ waitUntil: "load" });
			await pushToPages([page], await viewWire(active));
			await landed(page);
		},
		stop: async () => {
			for (const page of [...pages]) await dropStreams(page);
		},
		tab: async (address) => (await openAt(address ?? url)).page,
		close,
	};
}

/** Build one isolated board, serve its shipped page over loopback, and open a fresh test page. */
export async function openBoardSession(): Promise<BoardSession> {
	const bound = harness();
	const slot = await boardSlot();
	await slot.reset();
	const directory = join(slot.root, "board");
	mkdirSync(directory, { recursive: true });
	const storeDir = join(directory, "store");
	mkdirSync(storeDir, { recursive: true });
	const raw = createStore(storeDir, {
		root: "/Users/someone/my-pi-agent",
		key: "e2e",
		config: boardConfig({ wip: { ...DEFAULT_WIP, perOwner: MAX_WIP } }),
	});
	await raw.ensure();
	const ids = await seedBoard(raw, NOW);
	let clock = NOW + 10_000;
	const pages = new Set<Page>();
	const active: BoardActive = {
		store: raw,
		now: () => clock,
		display: { repo: raw.name(), root: raw.root(), where: raw.where() },
		pages,
	};
	slot.active = active;
	const url = slot.url;
	const clockOrigin = clock + CLOCK_AHEAD_MS;
	const pausedAt = clockOrigin + 60_000;
	const page = await bound.newPage({ viewport: VIEWPORT, reducedMotion: "reduce" }, { clockTime: clockOrigin });
	const pageObject = new BoardPage(page);
	pages.add(page);
	page.on("close", () => pages.delete(page));
	await pageObject.goto(url);
	await pushToPages([page], await viewWire(active));
	await landed(page);
	await page.clock.pauseAt(pausedAt);
	let closed = false;
	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		for (const open of [...pages]) await open.close().catch(() => undefined);
		pages.clear();
		if (slot.active === active) slot.active = undefined;
	};
	return {
		store: proxiedStore(raw, slot.sync),
		directory: storeDir,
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
			const result = await raw.mutate(id, op, actor, when);
			if (!result.ok) throw new Error(`mutating #${id}: ${result.error}`);
			await slot.sync();
		},
		sync: () => slot.sync(),
		close,
	};
}
