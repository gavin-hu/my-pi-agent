/**
 * Where the screen remembers the write scope between invocations, and the rule
 * that decides which layer opens.
 *
 * The scope decides which document a change writes — `~/.pi/agent/bytefly.json` or
 * `<root>/.pi/bytefly.json` — so it cannot be kept in either `bytefly.json`: the two
 * documents it governs are exactly the ones whose meaning it changes. This record is the
 * agent dir's own, a sibling of the update check's cache, and no scope reaches it.
 *
 * The rule for reading it back is the screen's own (`openingScope`): trust first, then
 * the record, then the shipped default. This module is the record and the rule.
 *
 * Both ends answer rather than throw — a missing, malformed or unwritable record falls back
 * to that rule, because a screen state must not be able to break the screen.
 */

import { join } from "node:path";
import { readJson, writeJsonFile } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { WriteScope } from "./store.ts";

/** The file name under `<agent-dir>/bytefly/`. */
export const SCOPE_RECORD_FILE = "panel.json";

/** Where the record lives for an agent directory. */
export function scopeRecordPath(agentDir: string): string {
	return join(agentDir, "bytefly", SCOPE_RECORD_FILE);
}

/** The remembered scope, or `undefined` when the record is absent, malformed or names something else. */
export function readScope(agentDir: string): WriteScope | undefined {
	const record = readJson(scopeRecordPath(agentDir));
	const scope = record?.scope;
	return scope === "global" || scope === "project" ? scope : undefined;
}

/**
 * Remember `scope` for the next invocation. Best effort: an agent dir that cannot be
 * written keeps this session's flip and loses the next one's, which is the failure a
 * reader can live with — the screen that just flipped is still right.
 */
export function writeScope(agentDir: string, scope: WriteScope): void {
	try {
		writeJsonFile(scopeRecordPath(agentDir), { scope });
	} catch {
		// A record is a convenience; the flip already applied to this session.
	}
}

/**
 * The scope a screen opens on: trust first, then what was remembered, then the shipped default.
 *
 * Trust comes first because an untrusted project has no project store to write, so a
 * remembered `project` can never be honoured there — the record is state, and the trust
 * decision is not its to make. The default is Project in a trusted project: the layer the
 * session runs and the one the repository keeps.
 */
export function openingScope(remembered: WriteScope | undefined, trusted: boolean): WriteScope {
	if (!trusted) return "global";
	return remembered ?? "project";
}
