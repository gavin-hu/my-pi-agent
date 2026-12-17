/**
 * The terminal e2e board fixture: one temp repository and agent directory, the shipped board
 * configuration, a real board session/store, the real team factories and one headless frame.
 *
 * Every case gets its own directories, session, store and frame and cleans them in `afterEach`;
 * the frame is a real `pi-tui` `TuiAltScreen` over the terminal double.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { SHARED_CONFIG_FILE } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { DEFAULT_WIP, MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { openBoardSession, type BoardSession } from "@gavin-hu/pi-bytefly-team/extensions/team/card/session.ts";
import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { registerMember } from "@gavin-hu/pi-bytefly-team/extensions/team/member/register.ts";
import { openTeamWindow, type TeamDeferred } from "@gavin-hu/pi-bytefly-team/extensions/team/member/window.ts";
import { createDeferred, registerRound } from "@gavin-hu/pi-bytefly-team/extensions/team/round.ts";
import { registerMail } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/register.ts";
import { createSessionBus } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/runtime.ts";
import { createHost, type TuiHost } from "../harness/host.ts";
import { HeadlessScreen } from "../harness/screen.ts";
import { BoardScreen } from "../screens/board.ts";

/** The fixed clock every seed and frame reads. */
export const NOW = 1_760_000_000_000;

/** The actors the seeded board belongs to, matching the web pair. */
export const LEAD: Actor = { id: "s-lead", label: "billing-lead" };
export const CORE: Actor = { id: "s-core", label: "billing-core" };
export const PERSON = personActor();

/** The session id this test process runs as, and the actor a lifecycle flow claims as. */
export const SESSION_ID = "s-flow";
export const FLOW_OWNER: Actor = { id: SESSION_ID, label: SESSION_ID };

/** The card titles the paired suites share. */
export const CARDS = {
	flow: "Export orders as CSV",
	backlog: "Invoice totals round the wrong way",
	working: "Billing webhook accepts orders",
	done: "Shipped change 1",
} as const;

/** The plan name the flow card's contract records; its file lives in the temp plan store. */
export const FLOW_PLAN = "2026-10-26-1105-export-orders.md";
const WORKING_PLAN = "2026-10-26-1105-billing-webhook.md";

/** The contract the flow card is written against, matching the web pair. */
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
	await apply(store, id, { kind: "contract", artifact: { record: plan }, ...FLOW_CONTRACT }, owner, now + 2);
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

/** Seed the paired board: the same shape the web fixture seeds, at the same fixed clock. */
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

/** One per-case terminal board session. */
export interface TuiBoardFixture {
	store: BoardStore;
	session: BoardSession;
	host: TuiHost;
	screen: HeadlessScreen;
	board: BoardScreen;
	ids: SeedIds;
	repo: string;
	agentDir: string;
	/** The absolute path of the flow card's plan file in the temp plan store. */
	planPath: string;
	now: () => number;
	tick: (ms?: number) => number;
	mutate: (id: string, op: Parameters<BoardStore["mutate"]>[1], actor: Actor, now?: number) => Promise<void>;
	close: () => Promise<void>;
}

function teamDeferred(): TeamDeferred {
	return {
		self: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")),
		seat: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/member/seat.ts")),
		teammate: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/roster/name.ts")),
		join: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/roster/join.ts")),
	};
}

/** The options an isolated terminal board takes; `mail` also registers the real session-bus. */
export interface TuiBoardOptions {
	/** Register the real mail/session-bus extension over the same team directory. */
	mail?: boolean;
}

/** Build one isolated terminal board session and register the real team factories over it. */
export async function openTuiBoard(options: TuiBoardOptions = {}): Promise<TuiBoardFixture> {
	const base = mkdtempSync(join(tmpdir(), "tui-e2e-"));
	const repo = join(base, "repo");
	const agentDir = join(base, "agent");
	mkdirSync(join(repo, CONFIG_DIR_NAME), { recursive: true });
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(
		join(repo, CONFIG_DIR_NAME, SHARED_CONFIG_FILE),
		JSON.stringify({
			team: {
				names: [CORE.label],
				wip: { ...DEFAULT_WIP, perOwner: MAX_WIP },
				pen: { authority: "person" },
			},
		}),
	);

	const screen = new HeadlessScreen();
	let clock = NOW + 10_000;
	const now = () => clock;
	try {
		const host = createHost({
			screen,
			cwd: repo,
			sessionId: SESSION_ID,
			sessionName: CORE.label,
			now,
		});
		const session = openBoardSession(host.pi, {
			defer: createDeferred(),
			agentDir,
			now,
		});
		const store = await session.store(repo);
		await store.ensure();
		const ids = await seedBoard(store, NOW);
		const planDir = await session.planDir(repo);
		mkdirSync(planDir, { recursive: true });
		const planPath = join(planDir, FLOW_PLAN);
		writeFileSync(planPath, "# Export orders\n");

		const window = openTeamWindow(host.pi, {
			defer: teamDeferred(),
			agentDir,
			now,
		});
		registerRound(host.pi, { session });
		registerMember(host.pi, { window });
		if (options.mail === true) {
			const bus = createSessionBus(host.pi, {
				now,
				dir: store.dir,
				heartbeatMs: 0,
				watchMs: 0,
				repo: { root: repo, key: "e2e", fromGit: false },
			});
			registerMail(host.pi, { bus });
		}
		const board = new BoardScreen(host);

		let closed = false;
		return {
			store,
			session,
			host,
			screen,
			board,
			ids,
			repo,
			agentDir,
			planPath,
			now,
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
				screen.close();
				rmSync(base, { recursive: true, force: true });
			},
		};
	} catch (error) {
		screen.close();
		rmSync(base, { recursive: true, force: true });
		throw error;
	}
}
