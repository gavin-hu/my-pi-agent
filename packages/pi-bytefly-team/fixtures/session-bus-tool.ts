/**
 * The `session` tool's harness: a bus in a temp directory, a `FakePi` carrying it, and the
 * tool registered the way Pi registers it.
 *
 * Two suites call that tool — the surface's own, and the one that pins what an inbox read
 * costs in the model's context — and a session built twice would be a session built two
 * ways. Pi's session name is what the bus derives its address from (card #1059), so the pair
 * is built here once: a case that joins starts from the name the session came back with.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createSessionBus, type SessionBus } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/runtime.ts";
import { registerTools, type TeamDoors } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/tools.ts";
import { closedDoors } from "@gavin-hu/pi-bytefly-team/extensions/team/doors.ts";
import { fakePane } from "../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../test/helpers/context.ts";
import { createFakePi } from "../../../test/helpers/fakes.ts";

/** The Pi surface the tool writes a label through, and reads one back from. */
interface SessionNameSurface {
	getSessionName(): string | undefined;
	setSessionName(name: string): void;
}

/** The `session` tool as the host holds it: every entry point a suite drives or renders. */
interface SessionTool {
	execute(
		id: string,
		params: unknown,
		signal?: undefined,
		update?: undefined,
		ctx?: ExtensionContext,
	): Promise<{ content: Array<{ type: string; text?: string }>; details: any; isError?: true }>;
	renderCall(args: unknown, theme: unknown, context?: { lastComponent?: unknown }): { render(width: number): string[] };
	renderResult(
		result: { content: Array<{ type: string; text?: string }>; details: unknown },
		options: { expanded: boolean },
		theme: unknown,
		context?: { lastComponent?: unknown },
	): { render(width: number): string[] };
}

interface BusToolSession {
	bus: SessionBus;
	ctx: ExtensionContext;
	pi: SessionNameSurface;
	tool: SessionTool;
}

/** What a case may state about the door and the person the join asks. */
interface BusToolOptions {
	/** The round's doors: absent is a build whose cards are off, which no tool door can name a session in. */
	doors?: TeamDoors;
	/** The person's answer to the first `ui.confirm`; `undefined` is no answer at all. */
	confirm?: boolean;
	/** Whether a person is here at all: `false` is a print or rpc turn, where nobody can be asked. */
	hasUI?: boolean;
}

/**
 * A name door over a stated list: the fixture's own take, so a case states the team it means.
 *
 * Deliberately dumber than `lib/record/team/name.ts` — this is the boundary a tool case asserts
 * (a stated name passes, anything else is refused, nothing is left to draw), and the real rule has
 * its own suite, `name.test.ts`, where the wearers and the retirements are.
 */
export function nameDoors(teammates: readonly string[]): TeamDoors {
	return {
		...closedDoors(),
		name: async (_ctx, wanted) => {
			if (wanted !== undefined) {
				return teammates.includes(wanted)
					? { kind: "take", name: wanted }
					: { kind: "refused", error: `the team's names are ${teammates.join(", ")}` };
			}
			return teammates[0] === undefined ? { kind: "unnamed" } : { kind: "take", name: teammates[0] };
		},
	};
}

/** One session on a bus of its own directory, named as Pi names it. */
export function busToolSession(
	dir: string,
	root: string,
	id: string,
	name: string,
	/** Entries the branch carries, so a case can put a session in a mode (#835's seat). */
	entries: readonly unknown[] = [],
	/** The doors a name is decided by, and the person a join asks. */
	options: BusToolOptions = {},
): BusToolSession {
	// One bus is one pane, and membership is keyed on the process: two peers sharing one pane would be
	// a single session wearing two ids, which is the confusion the bus no longer makes.
	let at = 1_000;
	const bus = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root, key: "shared" },
		// Advancing so a message id's numeric prefix orders sends even when a filesystem tick ties mtime.
		now: () => (at += 1),
		heartbeatMs: 0,
		...fakePane(),
	});
	const fake = createFakePi();
	fake.pi.setSessionName(name);
	registerTools(fake.pi, bus, options.doors);
	const tool = fake.tools.get("team");
	if (!tool) throw new Error("team tool not registered");
	const ctx = fakeCtx({
		cwd: root,
		sessionId: id,
		sessionName: name,
		branch: entries as never,
		...(options.confirm === undefined ? {} : { confirm: options.confirm }),
		...(options.hasUI === undefined ? {} : { hasUI: options.hasUI }),
	}).ctx as ExtensionContext;
	return { bus, ctx, tool: tool as SessionTool, pi: fake.pi };
}

/**
 * Joining puts a session on the bus, so a case that needs a peer joins it.
 *
 * No label: the bus derives the address from the title this session was built with (card #1059),
 * which is why the fixture's `name` is the word a case then addresses.
 */
export async function joinBusSession(target: BusToolSession): Promise<void> {
	await target.bus.start(target.ctx);
	// The word a record is filed under is a name since #1099, so the fixture hands one over the way a
	// team door does — the name the case gave the session, which is what another session sends to.
	const name = target.ctx.sessionManager.getSessionName();
	await target.bus.register({
		listen: false,
		...(name === undefined ? {} : { details: { team: { name } } }),
	});
}
