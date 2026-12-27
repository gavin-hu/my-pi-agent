/**
 * The repository's check gate: base's neutral `project.check` setting, read and written here for a
 * card's `verify`. Base owns the setting and reads it for project readiness; the team pack never
 * falls back to the retired `team.land.gate` leaf.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { normalizeProjectCheck, PROJECT_CHECK_KEY, PROJECT_SECTION } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import {
	projectDocumentRoot,
	SHARED_CONFIG_FILE,
	unsetConfigValueAt,
	writeConfigValueAt,
} from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { loadProjectConfig } from "@gavin-hu/pi-bytefly/lib/host/project.ts";
import type { BoardGate } from "../board/settings.ts";

/** The effective gate: the neutral setting recorded in the project document, or unset. */
export function readGateSetting(cwd: string, options: { agentDir?: string } = {}): BoardGate {
	return loadProjectConfig(cwd, options).check;
}

/** Record the gate neutrally in the project document; an empty command clears the key. */
export function writeGateSetting(cwd: string, command: BoardGate): void {
	const target = join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, SHARED_CONFIG_FILE);
	const normalized = normalizeProjectCheck(command);
	if (normalized === undefined) {
		unsetConfigValueAt(target, PROJECT_SECTION, [PROJECT_CHECK_KEY]);
	} else {
		writeConfigValueAt(target, PROJECT_SECTION, [PROJECT_CHECK_KEY], normalized);
	}
}
