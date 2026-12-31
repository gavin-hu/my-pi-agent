/**
 * The e2e driver: a test-only Pi extension that scripts model turns and seeds fixture state.
 *
 * Loaded only by the terminal e2e fixture through an explicit `-e` path. It registers the `e2e/driver`
 * faux provider whose responses come from the spec file, seeds fixture state on `session_start`
 * through the production stores, and writes the facts a test needs into the state file. Production
 * never loads it.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { DEFAULT_WIP, MAX_WIP } from "@gavin-hu/pi-bytefly-team/extensions/team/board/settings.ts";
import type { Actor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/contract.ts";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { personActor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/sign.ts";
import { openBoardSession } from "@gavin-hu/pi-bytefly-team/extensions/team/card/session.ts";
import { createDeferred } from "@gavin-hu/pi-bytefly-team/extensions/team/round/register.ts";
import { takeSeat } from "@gavin-hu/pi-bytefly-team/extensions/team/member/seat.ts";

export interface DriverStep {
	text?: string;
	toolCall?: { name: string; args: Record<string, unknown> };
}

export interface DriverTurn {
	prompt?: string;
	steps?: DriverStep[];
}

export interface ExtraCard {
	key?: string;
	create: {
		title: string;
		paths?: string[];
		note?: string;
		priority?: "high" | "normal" | "low";
		type?: "feature" | "bug" | "refactor" | "docs" | "test" | "chore";
		breaking?: boolean;
	};
	actor: Actor;
	at: number;
	ops?: Array<{ op: Record<string, unknown>; actor: Actor; at: number }>;
}

export interface RosterSeed {
	id: string;
	label: string;
	lastSeen?: number;
	mode?: string;
}

export interface BoardFixture {
	preset?: "paired" | "none";
	extraCards?: ExtraCard[];
	roster?: RosterSeed[];
	seat?: boolean;
}

export interface DriverSpec {
	fixture?: {
		board?: BoardFixture;
		vars?: Record<string, unknown>;
		activateTools?: string[];
	};
	turns?: DriverTurn[];
}

const NOW = 1_760_000_000_000;
const LEAD: Actor = { id: "s-lead", label: "billing-lead" };
const CORE: Actor = { id: "s-core", label: "billing-core" };
const PERSON = personActor();
const FLOW_PLAN = "2026-10-26-1105-export-orders.md";
const WORKING_PLAN = "2026-10-26-1105-billing-webhook.md";
const FLOW_CONTRACT = {
	goal: "An export downloads every order as CSV",
	acceptance: "A reader downloads one row per order",
	scopeOut: "No scheduled exports",
	verify: "bun --version",
} as const;

function readSpec(): DriverSpec {
	const path = process.env.TUI_E2E_SPEC;
	if (!path) return {};
	try {
		return JSON.parse(readFileSync(path, "utf8")) as DriverSpec;
	} catch {
		return {};
	}
}

function writeState(state: Record<string, unknown>): void {
	const path = process.env.TUI_E2E_STATE;
	if (!path) return;
	writeFileSync(path, JSON.stringify(state, null, 2));
}

async function apply(
	store: Awaited<ReturnType<ReturnType<typeof openBoardSession>["store"]>>,
	id: string,
	op: Parameters<typeof store.mutate>[1],
	actor: Actor,
	now: number,
): Promise<void> {
	const result = await store.mutate(id, op, actor, now);
	if (!result.ok) throw new Error(`seeding #${id}: ${result.error}`);
}

async function seedDone(
	store: Awaited<ReturnType<ReturnType<typeof openBoardSession>["store"]>>,
	id: string,
	owner: Actor,
	now: number,
): Promise<void> {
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

function teamDeferred(): ReturnType<typeof createDeferred> {
	return createDeferred();
}

export default function driver(pi: ExtensionAPI): void {
	const spec = readSpec();
	const turns = spec.turns ?? [];
	const faux = fauxProvider({
		provider: "e2e",
		api: "e2e-messages",
		models: [{ id: "driver", name: "E2E Driver", reasoning: false }],
	});
	const state: { turn: number; step: number; vars: Record<string, unknown> } = {
		turn: -1,
		step: 0,
		vars: { ...(spec.fixture?.vars ?? {}) },
	};
	const stateFile: Record<string, unknown> = { vars: state.vars };

	const readPath = (key: string): unknown => {
		let current: unknown = state.vars;
		for (const part of key.split(".")) {
			if (current === null || typeof current !== "object") return undefined;
			current = (current as Record<string, unknown>)[part];
		}
		return current;
	};

	const resolve = (value: unknown): unknown => {
		if (typeof value === "string") {
			if (value.startsWith("$")) {
				const found = readPath(value.slice(1));
				if (found !== undefined) return found;
			}
			return value;
		}
		if (Array.isArray(value)) return value.map(resolve);
		if (value !== null && typeof value === "object") {
			const out: Record<string, unknown> = {};
			for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
				out[key] = resolve(nested);
			}
			return out;
		}
		return value;
	};

	const respond = (context: unknown) => {
		// The faux provider shifts one response per call: put this factory back for the next call.
		faux.setResponses([respond]);
		const messages = (context as { messages?: Array<{ role?: string }> }).messages ?? [];
		const last = messages.at(-1);
		if (last?.role === "user") {
			state.turn += 1;
			state.step = 0;
		}
		const turn = turns[state.turn];
		const step = turn?.steps?.[state.step];
		state.step += 1;
		if (step?.toolCall !== undefined) {
			const args = resolve(step.toolCall.args) as Parameters<typeof fauxToolCall>[1];
			return fauxAssistantMessage(
				fauxToolCall(step.toolCall.name, args, { id: `e2e-call-${state.turn}-${state.step}` }),
				{
					stopReason: "toolUse",
				},
			);
		}
		if (step?.text !== undefined) return fauxAssistantMessage(fauxText(`${step.text} e2e-ack-${state.turn}`));
		return fauxAssistantMessage(fauxText(`e2e-ack-${state.turn}`));
	};
	faux.setResponses([respond]);

	pi.registerProvider(faux.provider);

	pi.on("tool_execution_end", (event) => {
		const result = event.result as { details?: Record<string, unknown> } | undefined;
		const details = result?.details;
		if (details === undefined || details === null) return;
		if (event.toolName === "plan" && typeof details.path === "string") state.vars.lastPlan = details.path;
		if (event.toolName === "card" && typeof details.card === "object" && details.card !== null) {
			const card = details.card as { id?: string };
			if (typeof card.id === "string") state.vars.lastCardId = card.id;
		}
		writeState(stateFile);
	});

	const seedFixture = async (cwd: string, sessionId: string): Promise<void> => {
		const board = spec.fixture?.board;
		if (board === undefined) return;
		try {
			const agentDir = getAgentDir();
			const session = openBoardSession(pi, { defer: teamDeferred(), agentDir });
			const store = await session.store(cwd);
			await store.ensure();
			state.vars.repo = cwd;
			state.vars.agentDir = agentDir;
			state.vars.storeDir = store.dir;
			state.vars.planDir = await session.planDir(cwd);
			state.vars.cards = {};
			const cards = state.vars.cards as Record<string, string>;

			if (board.preset !== "none") {
				const flowCard = await store.create(
					{ title: "Export orders as CSV", paths: ["src/reports"] },
					LEAD,
					NOW - 300_000,
				);
				await store.create(
					{ title: "Invoice totals round the wrong way", paths: ["src/billing/totals"] },
					LEAD,
					NOW - 240_000,
				);
				const working = await store.create(
					{
						title: "Billing webhook accepts orders",
						paths: ["src/billing", "src/api"],
						note: "routes wired",
						priority: "high",
						type: "feature",
						breaking: true,
					},
					LEAD,
					NOW - 180_000,
				);
				await apply(store, working.id, { kind: "claim" }, CORE, NOW - 179_000);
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
					NOW - 178_500,
				);
				await apply(
					store,
					working.id,
					{ kind: "present", sign: "approve", artifact: { record: WORKING_PLAN } },
					CORE,
					NOW - 178_000,
				);
				await apply(store, working.id, { kind: "approve", artifact: { record: WORKING_PLAN } }, PERSON, NOW - 177_000);
				await apply(store, working.id, { kind: "note", text: "no retries yet" }, CORE, NOW - 176_000);

				let doneId = "";
				for (let index = 1; index <= 2; index += 1) {
					const startedAt = NOW - 150_000 + index * 1000;
					const done = await store.create({ title: `Shipped change ${index}`, paths: ["src/old"] }, LEAD, startedAt);
					await seedDone(store, done.id, LEAD, startedAt);
					if (index === 1) doneId = done.id;
				}
				cards.flow = flowCard.id;
				cards.working = working.id;
				cards.done = doneId;
				const planDir = state.vars.planDir as string;
				mkdirSync(planDir, { recursive: true });
				const planPath = join(planDir, FLOW_PLAN);
				writeFileSync(
					planPath,
					`# Export orders\n\n${renderLedger({
						schema: LEDGER_SCHEMA,
						revision: 1,
						sections: {},
						approved: { at: "2026-10-26T11:05:00.000Z", sections: {} },
						deviations: [],
					})}`,
				);
				state.vars.planPath = planPath;
			}

			for (const extra of board.extraCards ?? []) {
				const card = await store.create(
					{
						title: extra.create.title,
						paths: extra.create.paths ?? [],
						...(extra.create.note === undefined ? {} : { note: extra.create.note }),
						...(extra.create.priority === undefined ? {} : { priority: extra.create.priority }),
						...(extra.create.type === undefined ? {} : { type: extra.create.type }),
						...(extra.create.breaking === undefined ? {} : { breaking: extra.create.breaking }),
					},
					extra.actor,
					extra.at,
				);
				if (extra.key !== undefined) cards[extra.key] = card.id;
				for (const step of extra.ops ?? []) {
					await apply(store, card.id, step.op as Parameters<typeof store.mutate>[1], step.actor, step.at);
				}
			}

			if (board.roster !== undefined) {
				const dir = join(store.dir, "members");
				mkdirSync(dir, { recursive: true });
				for (const row of board.roster) {
					const id = row.id === "$session" ? sessionId : row.id;
					writeFileSync(
						join(dir, `${id}.json`),
						JSON.stringify({
							id,
							label: row.label,
							mode: row.mode ?? "tui",
							pid: id === sessionId ? process.pid : 0,
							cwd,
							repoRoot: cwd,
							startedAt: 50,
							lastSeen: row.lastSeen ?? Date.now(),
							watching: { armed: true, wake: false },
						}),
					);
				}
			}

			if (board.seat === true) {
				await takeSeat({
					dir: store.dir,
					lockDir: store.lockDir(),
					now: Date.now(),
					holder: { id: sessionId },
				});
			}

			// Team configuration is the fixture's, not the service's: write it before a command reads it.
			const configPath = join(cwd, ".pi", "bytefly.json");
			mkdirSync(join(cwd, ".pi"), { recursive: true });
			let existing: Record<string, unknown> = {};
			try {
				existing = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
			} catch {
				existing = {};
			}
			const team = (existing.team as Record<string, unknown> | undefined) ?? {};
			existing.team = {
				...team,
				names: ["billing-core"],
				wip: { ...DEFAULT_WIP, perOwner: MAX_WIP },
				pen: { authority: "person" },
			};
			writeFileSync(configPath, JSON.stringify(existing, null, 2));
		} catch (error) {
			state.vars.seedError = error instanceof Error ? error.message : String(error);
		}
	};

	pi.on("session_start", async (_event, ctx) => {
		await seedFixture(ctx.cwd, ctx.sessionManager.getSessionId());
		const wanted = spec.fixture?.activateTools;
		if (Array.isArray(wanted) && wanted.length > 0) {
			pi.setActiveTools([...new Set([...pi.getActiveTools(), ...wanted])]);
		}
		writeState(stateFile);
	});
}
