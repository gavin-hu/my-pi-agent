import { afterAll, describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { busMessage } from "../../../../../test/helpers/bus.ts";
import {
	busToolSession as session,
	joinBusSession as joins,
	nameDoors,
} from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { JOIN_LABEL } from "../round/round.ts";
import { verbHelp, TEAM_VERBS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { createBusStore } from "./store.ts";
import { TEAM_DESCRIPTION } from "./tools.ts";
import type { SessionDetails } from "./types.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("session tool", () => {
	test("status lists both terminal sessions", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);

		const result = await frontend.tool.execute("call", { action: "status" }, undefined, undefined, frontend.ctx);
		expect(result.details.status.sessions.map((item: { label: string }) => item.label).sort()).toEqual([
			"backend",
			"frontend",
		]);
		// A message for an id the bus holds no record of: the one state the roster cannot count, because
		// it counts mail per record. Written through the store, since `send` resolves a label to a record,
		// and stamped rather than clocked, so the case reads no wall clock.
		await createBusStore({ dir }).writeMessage("gone-session", {
			id: "900-orphan",
			from: "s9",
			fromLabel: "amy",
			to: "gone-session",
			toLabel: "amy",
			kind: "message",
			text: "still here",
			at: 1_760_000_000_000,
		});
		const withOrphan = await frontend.tool.execute("call", { action: "status" }, undefined, undefined, frontend.ctx);
		expect(withOrphan.details.status.unaccounted?.count).toBe(1);
		expect(withOrphan.content[0]?.text).toContain("Unaccounted (1)");
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("an inbox heads the mail it could not read, and never reads it as empty", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const details = {
			action: "read",
			messages: [
				{
					id: "1-a",
					from: "s2",
					fromLabel: "backend",
					to: "s1",
					toLabel: "frontend",
					kind: "message",
					text: "is checkout.ts free?",
					at: 9_500,
				},
			],
			unreadable: ["0001-verify-billing.json"],
		};
		const collapsed = frontend.tool
			.renderResult({ content: [], details }, { expanded: false }, fakeTheme)
			.render(80)
			.join("\n");
		expect(collapsed).toContain("1 unreadable file");
		const expanded = frontend.tool
			.renderResult({ content: [], details }, { expanded: true }, fakeTheme)
			.render(80)
			.join("\n");
		expect(expanded).toContain("Unreadable mail");
		expect(expanded).toContain("0001-verify-billing.json");
		const empty = frontend.tool
			.renderResult(
				{ content: [], details: { action: "read", messages: [], unreadable: ["0001-verify-billing.json"] } },
				{ expanded: false },
				fakeTheme,
			)
			.render(80)
			.join("\n");
		expect(empty).not.toContain("Inbox empty");
	});

	test("an invalid action returns a model-readable error", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const result = await frontend.tool.execute("call", { action: "explode" }, undefined, undefined, frontend.ctx);
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toContain("unknown action");
	});

	test("join puts this session on the round, and claim takes a path", async () => {
		// Since #1607 the round's record and its mail are one surface, so the membership verbs are the
		// tool's own: `join` writes the name on the session's block, and `claim` takes the path lock. The
		// name is the team's — a door over the stated list — and the person answers the confirm.
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend", [], {
			doors: nameDoors(["billing-lead"]),
			confirm: true,
		});
		await frontend.bus.start(frontend.ctx);
		const joined = await frontend.tool.execute(
			"call",
			{ action: "join", name: "billing-lead" },
			undefined,
			undefined,
			frontend.ctx,
		);
		expect(joined.isError).toBeFalsy();
		expect((await frontend.bus.status()).onBus).toBe(true);

		const claim = await frontend.tool.execute(
			"call",
			{ action: "claim", paths: ["src/api"] },
			undefined,
			undefined,
			frontend.ctx,
		);
		expect(claim.isError).toBeFalsy();
		expect((await createBusStore({ dir }).claims()).map((claim) => claim.path)).toEqual(["src/api"]);
	});

	test("the transcript line neutralizes a peer label", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const rendered = frontend.tool.renderResult(
			{ content: [], details: { action: "send", delivered: ["back\u001b[31m\nend"] } },
			{ expanded: false },
			fakeTheme,
		);
		const out = rendered.render(80).join("\n");
		expect(out).not.toContain("\u001b");
		expect(out).toContain("Delivered to back [31m end");
	});

	test("the call line names the verb and what it acts on", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const send = frontend.tool
			.renderCall({ action: "send", to: "backend" }, fakeTheme, { lastComponent: undefined })
			.render(80)
			.join("\n");
		expect(send).toContain("team send backend");
		// A long call line still gives up columns rather than wrapping.
		expect(
			frontend.tool
				.renderCall({ action: "send", to: "backend", text: "x".repeat(200) }, fakeTheme, {
					lastComponent: undefined,
				})
				.render(20),
		).toHaveLength(1);
	});

	test("expanded status draws the sessions and the claims", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const rendered = frontend.tool.renderResult(
			{
				content: [],
				details: {
					action: "status",
					status: {
						me: { id: "s1", label: "frontend" },
						sessions: [
							{
								id: "s1",
								label: "frontend",
								cwd: "/repo/frontend",
								mode: "tui",
								unread: 0,
								pid: 1,
								repoRoot: "/repo",
								startedAt: 1,
								lastSeen: 2,
							},
							{
								id: "s2",
								label: "backend",
								cwd: "/repo/backend",
								mode: "tui",
								unread: 2,
								pid: 2,
								repoRoot: "/repo",
								startedAt: 1,
								lastSeen: 2,
							},
						],
						claims: [{ path: "src/api", owner: "s2", ownerLabel: "backend", at: 1 }],
						watching: { armed: true, wake: false },
					},
				},
			},
			{ expanded: true },
			fakeTheme,
		);
		const text = rendered.render(80).join("\n");
		expect(text).toContain("frontend · you");
		// The row no longer counts the claims: the block prints them as their own rows below it, so a
		// count in the trailing cell would say the same thing twice.
		expect(text).toContain("2 unread");
		expect(text).toContain("Claims");
		expect(text).toContain("src/api");
		for (const width of [40, 80]) {
			for (const line of rendered.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});

	test("collapsed status counts in the plural and names the watch", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const rendered = frontend.tool.renderResult(
			{
				content: [],
				details: {
					action: "status",
					status: {
						me: { id: "s1", label: "frontend" },
						sessions: [
							{
								id: "s1",
								label: "frontend",
								cwd: "/r",
								mode: "tui",
								unread: 0,
								pid: 1,
								repoRoot: "/r",
								startedAt: 1,
								lastSeen: 2,
							},
						],
						claims: [],
						watching: { armed: true, wake: true },
					},
				},
			},
			{ expanded: false },
			fakeTheme,
		);
		expect(rendered.render(80).join("\n")).toContain("1 session · you: watch wake");
	});

	test("the collapsed status is one line at 80, gone and not-on-bus included", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const status = {
			me: { id: "s1", label: "frontend" },
			onBus: false,
			sessions: [
				{ id: "s1", label: "frontend", unread: 0, state: "live" },
				{ id: "s2", label: "verify-billing", unread: 1, state: "gone" },
			],
			claims: [{ path: "src/api", owner: "s1", ownerLabel: "frontend", at: 1 }],
			watching: { armed: true, wake: false },
		};
		const rendered = frontend.tool.renderResult(
			{ content: [], details: { action: "status", status } },
			{ expanded: false },
			fakeTheme,
		);
		const lines = rendered.render(80);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("1 gone");
		expect(lines[0]).toContain("not on the bus");
	});

	test("empty results never print a bare success", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const line = (details: unknown): string =>
			frontend.tool.renderResult({ content: [], details }, { expanded: false }, fakeTheme).render(80).join("\n");
		expect(line({ action: "send", delivered: [] })).toContain("Delivered to nobody");
	});

	test("discard ends mail no record holds and counts what went", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		await joins(frontend);
		const store = createBusStore({ dir });
		await store.writeMessage("gone", busMessage("900-orphan", "gone"));

		const result = await frontend.tool.execute(
			"call",
			{ action: "discard", ids: ["900-orphan"] },
			undefined,
			undefined,
			frontend.ctx,
		);
		expect(result.content[0]?.text).toContain("Discarded 1.");
		expect(result.details.discarded).toEqual(["900-orphan"]);
		expect((await store.peek("gone", { limit: 10 })).mail).toEqual([]);
		await frontend.bus.stop();
	});

	test("discard leaves a copy a live peer holds, and names the peer", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const frontend = session(dir, "/repo/frontend", "s1", "frontend");
		const backend = session(dir, "/repo/backend", "s2", "backend");
		await joins(frontend);
		await joins(backend);
		const store = createBusStore({ dir });
		await store.writeMessage("s2", busMessage("900-held", "s2"));

		const result = await frontend.tool.execute(
			"call",
			{ action: "discard", ids: ["900-held"] },
			undefined,
			undefined,
			frontend.ctx,
		);
		const said = result.content[0]?.text ?? "";
		expect(said).toContain("Discarded 0");
		expect(said).toContain("900-held held by backend (live)");
		expect((await store.peek("s2", { limit: 10 })).mail).toHaveLength(1);
		await frontend.bus.stop();
		await backend.bus.stop();
	});

	test("a stale id is its own sentence, and a pane that never joined may still clear one", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		// No join: a reader's door, which is what a `-p` run's status call leaves it as.
		const reader = session(dir, "/repo/frontend", "s1", "frontend");
		const store = createBusStore({ dir });
		await store.writeMessage("gone", busMessage("900-orphan", "gone"));

		const gone = await reader.tool.execute(
			"call",
			{ action: "discard", ids: ["900-orphan"] },
			undefined,
			undefined,
			reader.ctx,
		);
		expect(gone.content[0]?.text).toContain("Discarded 1.");

		const stale = await reader.tool.execute(
			"call",
			{ action: "discard", ids: ["900-orphan"] },
			undefined,
			undefined,
			reader.ctx,
		);
		expect(stale.content[0]?.text).toContain("900-orphan not on this bus");
		await reader.bus.stop();
	});

	test("discard without an id is refused before anything is opened", async () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		const result = await frontend.tool.execute("call", { action: "discard" }, undefined, undefined, frontend.ctx);
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toContain("discard names the ids");
		await frontend.bus.stop();
	});

	test("the description is the round's sentence and the verb table, and nothing else", () => {
		// A summary clause used to sit between them, restating four verbs the table prints below. The
		// equality is the contract: prose cannot join the description without becoming a verb's own doc.
		expect(TEAM_DESCRIPTION).toBe(
			`The round's membership doors work off-team — ${JOIN_LABEL}. ${verbHelp(TEAM_VERBS)}`,
		);
	});

	test("every verb the protocol accepts draws a line, and the seat's read draws its own", () => {
		const frontend = session(scratchDir(temps, "pi-session-bus-"), "/repo/frontend", "s1", "frontend");
		// The collapsed line is a switch over details a record may hold, so the list it must answer is the
		// table's rather than the union a type remembers: `state` reached that switch with no case and
		// answered `undefined`, which the frame clipped into a crash (2026-12-11, `crashes.json`).
		const actions = TEAM_VERBS.actions as SessionDetails["action"][];
		for (const action of actions) {
			const details: SessionDetails = { action };
			for (const expanded of [false, true]) {
				const drawn = frontend.tool.renderResult({ content: [], details }, { expanded }, fakeTheme).render(80);
				expect(drawn.length).toBeGreaterThan(0);
				expect(drawn.every((line) => typeof line === "string")).toBe(true);
			}
		}
		// The shape the crash carried: the seat's read answers the cards half's details, and its one line
		// names the session serving rather than the `undefined` the two halves disagreed about.
		const seat: SessionDetails = { action: "state", me: { label: "gavin", seat: "held" } };
		const drawn = frontend.tool
			.renderResult({ content: [], details: seat }, { expanded: false }, fakeTheme)
			.render(80)
			.join("\n");
		expect(drawn).toContain("gavin");
		expect(drawn).toContain("held");
	});
});
