/**
 * The repository's check gate: the neutral `project.check` setting, with the legacy team
 * `team.land.gate` read and migrated for projects written before the setting moved.
 *
 * Base owns the neutral setting and never reads the legacy one. The team pack reads it here and
 * migrates on read or write: the neutral leaf is written first, then the legacy leaf is unset so
 * a failed write leaves the old setting in force.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { normalizeProjectCheck, PROJECT_CHECK_KEY, PROJECT_SECTION } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import {
	configValueAt,
	projectDocumentRoot,
	SHARED_CONFIG_FILE,
	unsetConfigValueAt,
	writeConfigValueAt,
} from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { readJson } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { loadProjectConfig } from "@gavin-hu/pi-bytefly/lib/host/project.ts";
import { normalizeGate, type BoardGate } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";

/** The legacy section and leaf this migration retires. */
const LEGACY_SECTION = "team";
const LEGACY_PATH = ["land", "gate"] as const;

interface GateDocument {
	path: string;
	raw: Record<string, unknown> | undefined;
}

function gateDocuments(cwd: string, options: { agentDir?: string }): GateDocument[] {
	const agentDir = options.agentDir ?? getAgentDir();
	const globalPath = join(agentDir, SHARED_CONFIG_FILE);
	const projectPath = join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, SHARED_CONFIG_FILE);
	return [
		{ path: globalPath, raw: readJson(globalPath) },
		{ path: projectPath, raw: readJson(projectPath) },
	];
}

/** Migrate one document's if a valid legacy gate is there; failures keep the legacy setting in force. */
function migrateDocument(document: GateDocument, command: string): void {
	try {
		writeConfigValueAt(document.path, PROJECT_SECTION, [PROJECT_CHECK_KEY], command);
		unsetConfigValueAt(document.path, LEGACY_SECTION, LEGACY_PATH);
	} catch {
		// A malformed or unwritable document is left untouched; the caller still answers with the legacy value.
	}
}

/** The effective gate: the neutral setting when recorded, else the legacy setting migrated on read. */
export function readGateSetting(cwd: string, options: { agentDir?: string } = {}): BoardGate {
	const neutral = loadProjectConfig(cwd, options).check;
	if (neutral !== undefined) return neutral;
	let legacy: BoardGate;
	let source: GateDocument | undefined;
	for (const document of gateDocuments(cwd, options)) {
		const raw = configValueAt(document.raw, [LEGACY_SECTION, ...LEGACY_PATH]);
		if (raw === undefined) continue;
		legacy = normalizeGate(raw);
		source = legacy === undefined ? undefined : document;
	}
	if (legacy === undefined) return undefined;
	if (source !== undefined) migrateDocument(source, legacy);
	return legacy;
}

/** Record the gate neutrally in the project document and clear any legacy leaf there. */
export function writeGateSetting(cwd: string, command: BoardGate): void {
	const target = join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, SHARED_CONFIG_FILE);
	const normalized = normalizeProjectCheck(command);
	if (normalized === undefined) {
		unsetConfigValueAt(target, PROJECT_SECTION, [PROJECT_CHECK_KEY]);
	} else {
		writeConfigValueAt(target, PROJECT_SECTION, [PROJECT_CHECK_KEY], normalized);
	}
	unsetConfigValueAt(target, LEGACY_SECTION, LEGACY_PATH);
}
