/**
 * Whether Pi's own settings files state a preference explicitly.
 *
 * The merged settings a session reads fill defaults, so they cannot distinguish a reader who chose
 * `quietStartup: false` from one who never touched it. The look defaults need that distinction:
 * bytefly's default applies only when neither file names the key, and an explicit choice wins.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { readJson } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { projectDocumentRoot } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

/** Which of the two appearance preferences a settings file names. */
export interface ExplicitPiSettings {
	quietStartup: boolean;
	theme: boolean;
}

function stated(path: string, key: string): boolean {
	const document = readJson(path);
	return document !== undefined && key in document;
}

/** Read the global and project settings documents for explicit startup/theme keys. */
export function explicitPiSettings(cwd: string, options: { agentDir?: string } = {}): ExplicitPiSettings {
	const agentDir = options.agentDir ?? getAgentDir();
	const paths = [join(agentDir, "settings.json"), join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, "settings.json")];
	return {
		quietStartup: paths.some((path) => stated(path, "quietStartup")),
		theme: paths.some((path) => stated(path, "theme")),
	};
}
