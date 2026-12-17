/**
 * The web e2e board fixture: one temp store, the shipped page server and one fresh browser context.
 *
 * Every case gets its own board, its own server and its own context/page, and cleans all three in
 * `afterEach`; only the browser process is shared by the file and closed in `afterAll`.
 */

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, BrowserContext } from "@playwright/test";
import { serveHttp } from "@gavin-hu/pi-bytefly/extensions/serve/serve.ts";
import { CARDS_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/board/path.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { DEFAULT_WIP, MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { boardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { BOARD_BASE } from "@gavin-hu/pi-bytefly-team/extensions/team/card/page-pointer.ts";
import { boardWire, buildView } from "@gavin-hu/pi-bytefly-team/extensions/team/card/view.ts";
import { createBoardServer } from "@gavin-hu/pi-bytefly-team/extensions/team/transport/server.ts";
import { boardClientJs } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import { renderBoardPage } from "@gavin-hu/pi-bytefly-team/extensions/team/view/page.ts";
import { BoardPage } from "../pages/board.page.ts";
import { VIEWPORT } from "../playwright.config.ts";

/** The fixed clock every seed and frame reads. */
export const NOW = 1_760_000_000_000;

/** The two sessions and the person the seeded records belong to. */
export const LEAD: Actor = { id: "s-lead", label: "billing-lead" };
export const CORE: Actor = { id: "s-core", label: "billing-core" };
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

/** Build one isolated board, serve its shipped page over loopback, and open a fresh browser context. */
export async function openBoardSession(browser: Browser): Promise<BoardSession> {
	const directory = mkdtempSync(join(tmpdir(), "web-e2e-"));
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
		const origin = await serveHttp({ ports: [0] });
		const started = await createBoardServer({
			mount: async (spec) => {
				const mounted = origin.mount({
					prefix: spec.prefix,
					handler: spec.handler,
					...(spec.maxBodyBytes === undefined ? {} : { maxBodyBytes: spec.maxBodyBytes }),
					...(spec.idle === undefined ? {} : { idle: spec.idle }),
					...(spec.timer === undefined ? {} : { timer: spec.timer }),
					...(spec.retryMs === undefined ? {} : { retryMs: spec.retryMs }),
				});
				if (mounted === undefined) return { kind: "refused", reason: `${spec.prefix} is already served` };
				return {
					kind: "mounted",
					mount: {
						base: mounted.base,
						origin: mounted.origin,
						port: mounted.port,
						release: async () => {
							await mounted.release();
							await origin.close();
						},
					},
				};
			},
			session: "web-e2e",
			dirs: [join(store.dir, CARDS_DIR_NAME)],
			page: async (tab) =>
				renderBoardPage({
					view: tab,
					base: BOARD_BASE,
					repo: store.name(),
					root: store.root(),
					where: store.where(),
				}),
			script: boardClientJs(),
			view: async () => {
				const { cards, skipped, bytes } = await store.scan();
				const at = clock;
				return boardWire(
					buildView({
						cards,
						now: at,
						bytes,
						skipped,
						repo: store.name(),
						root: store.root(),
						where: store.where(),
					}),
				);
			},
		});
		if (started.kind === "refused") throw new Error(started.reason);
		const server = started.server;
		const context = await browser.newContext({ viewport: VIEWPORT, reducedMotion: "reduce" });
		const pageObject = new BoardPage(await context.newPage());
		await pageObject.goto(server.url);
		let closed = false;
		return {
			store,
			directory,
			ids,
			page: pageObject,
			context,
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
			close: async () => {
				if (closed) return;
				closed = true;
				await context.close().catch(() => undefined);
				await server.close().catch(() => undefined);
				await origin.close().catch(() => undefined);
				rmSync(directory, { recursive: true, force: true });
			},
		};
	} catch (error) {
		rmSync(directory, { recursive: true, force: true });
		throw error;
	}
}
