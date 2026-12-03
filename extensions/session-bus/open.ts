/**
 * What a start must do, and what it may do without.
 *
 * A start is one question — where is this repository's bus, and which row if any does this pane own —
 * and the steps to answer it: the directory, this machine's identity, the store, this process's start
 * token, who this pane is, and the row it already holds. Only the directory and the store are the
 * read's to pay for. The identity is a file a peer on another machine judges this one by, and the
 * token is what tells a reused pid from a live one; a board reads neither, so neither may refuse one.
 * A start that cannot have them comes back saying which it skipped, and the board opens on what is
 * left.
 *
 * The steps live here rather than in `runtime.ts` because they are a sequence with one answer, while
 * the runtime is the membership they sometimes find — and because a runtime that had stopped opening
 * on a host file could only say "session bus is not started." about a bus whose files were all there.
 *
 * Loaded with `import()` from the start, so a session that never calls one pays nothing for it and the
 * entry's static graph does not move. Every import below is already on that graph or is one of the two
 * the start has always deferred.
 */

import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../../lib/core/errors.ts";
import { realPathOfNearest } from "../../lib/core/path.ts";
import { startTokenOf } from "../../lib/host/spawn.ts";
import type { HostIdentity } from "../../lib/session/hosts.ts";
import { BUS_DIR_NAME } from "../../lib/session/layout.ts";
import type { RosterSeams } from "../../lib/session/roster.ts";
import type { SessionBusOptions } from "./api.ts";
import { type PaneFacts, rowOfPane } from "./own-record.ts";
import { sessionMode } from "./protocol.ts";
import { type BusStore, createBusStore } from "./store.ts";
import type { SessionRecord } from "./types.ts";

/**
 * The words the board draws for a step a start skipped.
 *
 * A sentence, not a flag: the summary row and `session status` print this same string, and two words
 * for one state is how a footer and a transcript come to disagree.
 */
export const DEGRADED_WORDS = {
	identity: "no host identity",
	token: "no start token",
} as const;

/** What a start answers: the bus this session may read, and what the start could not do. */
export interface BusOpening {
	store: BusStore;
	self: PaneFacts;
	identity: HostIdentity | undefined;
	/** This machine's id, as records and claims name it; absent when nothing wrote an identity. */
	host: string | undefined;
	/** The row this pane already owns, or nothing while the pane is a reader. */
	record: SessionRecord | undefined;
	/** The steps this start skipped, in {@link DEGRADED_WORDS}' words; empty is the ordinary case. */
	degraded: readonly string[];
}

/** Everything a start reads, taken from the runtime's own closure so the two cannot disagree. */
export interface OpenInput {
	pi: ExtensionAPI;
	context: ExtensionContext;
	options: SessionBusOptions;
	seams: RosterSeams;
	pid: number;
	now(): number;
}

/** One step a start can do without: the value it found, or the word for its absence and why. */
interface Step<T> {
	value?: T;
	missed?: string;
	reason?: string;
}

/**
 * Run a step that may not be there.
 *
 * Absent and refused answer the same way here — the board opens either way — but only a refusal has a
 * sentence for stderr, so a host file that cannot be written is reported once rather than swallowed
 * along with the word that says it was not.
 */
async function soft<T>(missed: string, run: () => Promise<T | undefined>): Promise<Step<T>> {
	try {
		const value = await run();
		return value === undefined ? { missed } : { value };
	} catch (error) {
		return { missed, reason: messageOf(error) };
	}
}

/**
 * Open this repository's bus for a start.
 *
 * The order is the dependencies': an identity before a store filed under it, a store before the row
 * read in it. Nothing here writes a record — `store.ensure` creates the directories a bus lives in
 * and nothing else — so a start that fails at a step leaves the files as it found them.
 */
export async function openBus(input: OpenInput): Promise<BusOpening> {
	const { options, seams, now } = input;
	// Canonical once, here: the root git reports is a real path, so an unresolved cwd does not contain
	// the paths a caller resolves against it.
	const cwd = realPathOfNearest(input.context.cwd);
	// Filed beside the board, under the identity two machines agree on, with a bus an older build wrote
	// at the flat spelling taken across once.
	const agentDir = getAgentDir();
	const { repoStoreDirFor } = await import("../../lib/store-paths.ts");
	const located =
		options.dir === undefined
			? await repoStoreDirFor(
					input.pi,
					cwd,
					agentDir,
					BUS_DIR_NAME,
					(found) => join(agentDir, BUS_DIR_NAME, found.key),
					{
						repo: options.repo,
					},
				)
			: undefined;
	const dir = options.dir ?? located?.dir;
	// One of the two always answered: a caller supplies the directory, or the resolver did.
	if (dir === undefined) throw new Error("the session bus could not resolve its directory");
	const repo = options.repo ?? located?.repo;
	const degraded: string[] = [];
	const keep = (step: Step<unknown>): void => {
		const missed = step.missed;
		if (missed === undefined) return;
		degraded.push(missed);
		// Once, at the start: a session with no tool call open reads it here or nowhere.
		if (step.reason !== undefined) options.stderr?.(`session-bus: ${missed}: ${step.reason}`);
	};
	// This machine's identity, made on first use: the host every record and claim names. A caller that
	// names it supplies the answer, a suite may read it through its seam, and a caller that named its
	// own directory and no seam skips the file rather than writing into the agent directory.
	const readHost =
		options.readHost ?? (async () => (await import("../../lib/session/hosts.ts")).ensureHostIdentity(agentDir));
	const identityStep: Step<HostIdentity> =
		options.host !== undefined
			? { value: options.host }
			: options.dir !== undefined && options.readHost === undefined
				? {}
				: await soft(DEGRADED_WORDS.identity, readHost);
	keep(identityStep);
	const identity = identityStep.value;
	// The one step whose failure is the read's: a bus whose files cannot be made is not a bus.
	let store: BusStore;
	try {
		store = options.store ?? createBusStore(identity === undefined ? { dir } : { dir, host: identity.id });
		await store.ensure();
	} catch (error) {
		throw new Error(`the session bus store could not be opened: ${messageOf(error)}`);
	}
	// Asked once, when the bus starts: a reused pid is settled from the record afterwards, so no
	// heartbeat tick spawns `ps`, and a session that never joins pays nothing in its factory.
	const tokenStep = await soft(DEGRADED_WORDS.token, async () => (seams.token ?? startTokenOf)(input.pid));
	keep(tokenStep);
	const self: PaneFacts = {
		pane: {
			pid: input.pid,
			...(identity === undefined ? {} : { host: identity.id }),
			...(tokenStep.value === undefined ? {} : { startToken: tokenStep.value }),
		},
		id: input.context.sessionManager.getSessionId(),
		cwd,
		repoRoot: repo?.root ?? cwd,
		mode: sessionMode(input.context.mode),
		now: now(),
	};
	// The row this pane owns, and nothing else: a `/new` and a `/reload` find the one the process
	// already has, a restart finds none (its pid is new), and another process's row under this id is
	// found and refused rather than taken — `own-record.ts` owns that rule.
	const record = await rowOfPane(store, self.pane, self.id);
	return { store, self, identity, host: identity?.id, record, degraded };
}
