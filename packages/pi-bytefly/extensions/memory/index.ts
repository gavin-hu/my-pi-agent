/**
 * memory — durable cross-session notes for Pi.
 *
 * Registers a single `memory` tool (`add`/`update`/`forget`/`merge`/`list`), a `/memory` command,
 * and a hidden `[MEMORY]` context injection. Notes are stored as human-editable
 * markdown in two files — global under the agent directory, project under the
 * repository root's `.pi/` — so they survive `/new`, `/resume`, and `/tree`.
 *
 * Load with:  pi --extension ./extensions/memory
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { registerCommands } from "./commands.ts";
import { loadMemoryConfig } from "./config.ts";
import { buildInjection, MEMORY_CONTEXT_MARKER } from "./recall.ts";
import { createMemoryRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";
import { MEMORY_CONTEXT_TYPE } from "./types.ts";

export { MEMORY_CONTEXT_MARKER };

/**
 * The label this session's notes carry, resolved through the base session-label contract.
 *
 * The contract's provider names the session when one is loaded; otherwise the contract answers
 * with this session's own name, else anonymous. Nothing here reads the round's store.
 */
export async function labelOfSession(pi: Pick<ExtensionAPI, "events">, ctx: ExtensionContext): Promise<string> {
	const { resolveSessionLabel } = await import("@gavin-hu/pi-bytefly/lib/record/session/label.ts");
	return resolveSessionLabel(pi, ctx);
}

function isMemoryContext(message: AgentMessage): boolean {
	return (message as AgentMessage & { customType?: string }).customType === MEMORY_CONTEXT_TYPE;
}

export default function memory(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("memory")) return;
	const runtime = createMemoryRuntime(pi);
	// The retention rule, loaded by the first request that needs it: a `context`
	// filter is not a surface a session start should pay for.
	let retention: Promise<typeof import("@gavin-hu/pi-bytefly/lib/host/notice.ts")> | undefined;

	registerTools(pi, runtime);
	registerCommands(pi, runtime);

	// Started, not awaited: the store read runs beside the reload, and the first turn waits
	// through `ready`, so one turn no longer pays for a scan the session may never need.
	pi.on("session_start", (_event, ctx) => {
		runtime.setConfig(loadMemoryConfig(ctx.cwd));
		// Resolved on the first write: the label waits for one git call and one roster read,
		// neither of which a session that only reads notes ever needs.
		runtime.setActor(() => labelOfSession(pi, ctx));
		runtime.load(ctx.cwd, ctx.isProjectTrusted()).then(
			(warning) => {
				if (warning && ctx.hasUI) ctx.ui.notify(plainDoor(`memory: ${warning}`), "warning");
			},
			() => {
				// `load` catches resolution and per-store read failures into its warning; an
				// unexpected rejection still leaves the empty runtime ready and the tool answers.
			},
		);
	});

	// Restate the store before each run: kind-ordered, bounded by the config cap, and
	// carrying the beliefs a peer reasserted since this session last looked.
	pi.on("before_agent_start", async () => {
		await runtime.ready();
		const config = runtime.config();
		if (!config.inject) return undefined;
		runtime.refresh();
		const body = buildInjection(runtime.entries(), {
			maxBytes: config.maxInjectBytes,
			now: runtime.now(),
			changes: runtime.changedBeliefs(),
		});
		if (!body) return undefined;
		return { message: { customType: MEMORY_CONTEXT_TYPE, content: body, display: false } };
	});

	// Keep only the newest injection; older runs' copies are dropped.
	pi.on("context", async (event) => {
		const { retainNewest } = await (retention ??= import("@gavin-hu/pi-bytefly/lib/host/notice.ts"));
		const kept = retainNewest(event.messages, isMemoryContext);
		return kept ? { messages: kept } : undefined;
	});

	pi.on("session_shutdown", () => {
		// The reset is synchronous, and `readStores` checks the generation before it assigns:
		// nothing from this session can repopulate the view after it ended, and the host has
		// nothing to await (#1201).
		runtime.reset();
	});
}
