/**
 * What a start may do without: this machine's identity, and this process's start token.
 *
 * Both are writes or host calls a board never reads — an identity file a peer on another machine
 * judges this one by, and the `ps` token that tells a reused pid from a live one — so neither may
 * refuse a read. The cases drive the two steps to their failure and hold what a person then sees: a
 * board that still opens, a word saying which step was skipped, one line on stderr with the reason,
 * and a join that still writes a row. The last case is the counterweight: a bus whose store cannot be
 * made is not a bus, and its refusal names that step instead of saying nothing was started.
 *
 * A suite of its own because `runtime.test.ts` and `extension.test.ts` are named in `LONG_SUITES` at
 * heights that may only fall, and `start.test.ts` did not exist to extend.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir, tempDir, withAgentDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { DEFAULT_SESSION_BUS_CONFIG, loadSessionBusConfig, normalizeSessionBusConfig } from "./open.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { type BusStore, createBusStore } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000;

/** A bus over one scratch directory, with the host's own facts stubbed so the suite never has them. */
function bus(dir: string, overrides: Parameters<typeof createSessionBus>[1] = {}): SessionBus {
	return createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => NOW,
		heartbeatMs: 0,
		watchMs: 0,
		alive: () => true,
		// This process's start token, so a case about another step is not also a case about `ps`.
		startTokenFn: () => "started-here",
		...overrides,
	});
}

/** One pane's context: a session id, a cwd, and the start's own event. */
function pane(sessionId = "s-1"): ExtensionContext {
	return fakeCtx({ cwd: "/repo", sessionId, sessionName: "frontend", mode: "json" }).ctx as ExtensionContext;
}

describe("a start that cannot have its optional steps", () => {
	test("opens the board when the identity file cannot be written, and names that step", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const lines: string[] = [];
		const started = bus(dir, {
			readHost: async () => {
				throw new Error("EACCES: permission denied");
			},
			stderr: (line) => lines.push(line),
		});
		await started.start(pane());
		const status = await started.status();
		expect(status.degraded).toEqual(["no host identity"]);
		// The words are one table's, so the payload and the footer cannot come to two spellings.
		expect(status.onBus).toBe(false);
		expect(lines).toEqual(["session-bus: no host identity: EACCES: permission denied"]);
		await started.stop();
	});

	test("opens the board when the process token cannot be read, and joins anyway", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const started = bus(dir, {
			startTokenFn: () => {
				throw new Error("ps: not found");
			},
		});
		await started.start(pane());
		expect((await started.status()).degraded).toEqual(["no start token"]);
		// The degraded step is not a dead bus: the one door that writes a row still writes one, and the
		// row it mints simply carries no token for a later start to match on.
		const record = await started.register({ details: { team: { name: "frontend" } } });
		expect(record.pid).toBeGreaterThan(0);
		expect(record.startToken).toBeUndefined();
		const status = await started.snapshot();
		expect(status.sessions.map((session) => session.label)).toEqual(["frontend"]);
		await started.stop();
	});

	test("says nothing when the host simply cannot date a process", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const lines: string[] = [];
		// A host with no `ps` answers nothing rather than failing, and `rosterStateOf` reads an undated pid
		// as `quiet` — so nothing here is a step a start skipped, and nothing is refused either.
		const started = bus(dir, { startTokenFn: () => undefined, stderr: (line) => lines.push(line) });
		await started.start(pane());
		expect((await started.status()).degraded).toBeUndefined();
		const record = await started.register({ details: { team: { name: "frontend" } } });
		expect(record.startToken).toBeUndefined();
		expect(lines).toEqual([]);
		await started.stop();
	});

	test("draws the mail nobody holds, so the case this card came from is reachable", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const started = bus(dir, {
			readHost: async () => {
				throw new Error("no file");
			},
		});
		await started.start(pane());
		// The mail an earlier pane left for a record that has since gone: nobody's, and the tab that ends it.
		await createBusStore({ dir }).writeMessage("s-gone", {
			id: "1794547913406-450281a3",
			from: "s-gavin",
			fromLabel: "gavin",
			to: "s-gone",
			toLabel: "tina",
			kind: "message",
			text: "can you take the roster card?",
			at: NOW,
		});
		const snapshot = await started.snapshot();
		expect(snapshot.degraded).toEqual(["no host identity"]);
		expect(snapshot.unaccounted?.count).toBe(1);
		await started.stop();
	});

	test("refuses a store that cannot be opened, naming that step rather than the not-started word", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		// The cast names the guarantee: the start only calls `ensure` before anything else reads it.
		const broken = {
			ensure: async () => {
				throw new Error("ENOSPC: no space left on device");
			},
		} as unknown as BusStore;
		const started = bus(dir, { store: broken });
		await expect(started.start(pane())).rejects.toThrow(
			"the session bus store could not be opened: ENOSPC: no space left on device",
		);
		// Retryable, as a start that failed at the store always was: the next call asks the store again.
		await expect(started.status()).rejects.toThrow("session bus is not started.");
	});
});

/**
 * The one section a start reads: the mail's two ages, and the switch beside them that ends the notes a
 * read told.
 *
 * Here rather than in a suite of its own because `runtime.test.ts` and `extension.test.ts` are named
 * in `LONG_SUITES` at heights that may only fall, and this file is the start's spare room.
 */
describe("the section a start reads", () => {
	test("states the protocol's constants as its defaults, in minutes", () => {
		expect(DEFAULT_SESSION_BUS_CONFIG).toEqual({
			messageTtlMinutes: 1_440,
			unheldGraceMinutes: 60,
			clearOnRead: false,
		});
	});

	test("clamps a stated age, and keeps the default when the value is not a number", () => {
		const base = DEFAULT_SESSION_BUS_CONFIG;
		expect(normalizeSessionBusConfig({ messageTtlMinutes: 30, unheldGraceMinutes: 0 }, base)).toEqual({
			messageTtlMinutes: 30,
			unheldGraceMinutes: 0,
			clearOnRead: false,
		});
		// A message must live some time, a week is the most either age may be, and a grace of 0 is legal.
		expect(normalizeSessionBusConfig({ messageTtlMinutes: 0, unheldGraceMinutes: 99_999 }, base)).toEqual({
			messageTtlMinutes: 1,
			unheldGraceMinutes: 10_080,
			clearOnRead: false,
		});
		expect(normalizeSessionBusConfig({ messageTtlMinutes: "a day", unheldGraceMinutes: null }, base)).toEqual(base);
	});

	test("turns clearing on for the literal true, and keeps the mail for anything else", () => {
		const base = DEFAULT_SESSION_BUS_CONFIG;
		expect(normalizeSessionBusConfig({ clearOnRead: true }, base).clearOnRead).toBe(true);
		// A switch whose typo keeps the mail: the safe end, and the one the page promises.
		expect(normalizeSessionBusConfig({ clearOnRead: "yes" }, base).clearOnRead).toBe(false);
	});

	test("reads the project's document over the defaults and answers in milliseconds", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("pi-session-bus-cwd-");
			mkdirSync(join(cwd, CONFIG_DIR_NAME), { recursive: true });
			writeFileSync(
				join(cwd, CONFIG_DIR_NAME, "bytefly.json"),
				JSON.stringify({ "session-bus": { messageTtlMinutes: 90 } }),
			);
			expect(loadSessionBusConfig(cwd)).toEqual({
				messageTtlMs: 90 * 60_000,
				unheldGraceMs: 60 * 60_000,
				clearOnRead: false,
			});
			// The agent directory the write above did not touch is the global layer: absent, defaults.
			expect(agentDir).not.toBe(cwd);
		});
	});
});
