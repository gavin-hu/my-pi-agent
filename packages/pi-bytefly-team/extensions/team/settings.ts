/**
 * The team pack's settings contribution: the whole Team group `/bytefly` shows when this pack is
 * loaded.
 *
 * The descriptors are declarative so base renders and validates them without importing the team's
 * section normalizer; the loader keeps its normalizer in its own config path.
 */

import type { SettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import {
	DEFAULT_AUTHORITY,
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WIP,
	MAX_TEAMMATES,
	MAX_WIP,
} from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { MAX_LABEL } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";

const MAX_NAMES_LENGTH = MAX_TEAMMATES * (MAX_LABEL + 2);

export const TEAM_SETTINGS: SettingsContribution = {
	rows: [
		{
			id: "team.wip.plan",
			group: "Team",
			label: "Plan limit",
			description: "How many cards the board lets a repository plan at once, 1 to 20; `bytefly.json` `team.wip.plan`.",
			source: "bytefly",
			kind: "text",
			fallback: String(DEFAULT_WIP.plan),
			json: "number",
			options: [],
			maxLength: String(MAX_WIP).length,
			validation: { kind: "integer", min: 1, max: MAX_WIP },
			config: { section: "team", path: ["wip", "plan"] },
		},
		{
			id: "team.wip.execute",
			group: "Team",
			label: "Execute limit",
			description:
				"How many cards the board lets a repository execute at once, 1 to 20; `bytefly.json` `team.wip.execute`.",
			source: "bytefly",
			kind: "text",
			fallback: String(DEFAULT_WIP.execute),
			json: "number",
			options: [],
			maxLength: String(MAX_WIP).length,
			validation: { kind: "integer", min: 1, max: MAX_WIP },
			config: { section: "team", path: ["wip", "execute"] },
		},
		{
			id: "team.wip.perOwner",
			group: "Team",
			label: "Cards per session",
			description:
				"How many cards one session may hold in flight at once, 1 to 20; `bytefly.json` `team.wip.perOwner`.",
			source: "bytefly",
			kind: "text",
			fallback: String(DEFAULT_WIP.perOwner),
			json: "number",
			options: [],
			maxLength: String(MAX_WIP).length,
			validation: { kind: "integer", min: 1, max: MAX_WIP },
			config: { section: "team", path: ["wip", "perOwner"] },
		},
		{
			id: "team.pen.authority",
			group: "Team",
			label: "Who signs",
			description:
				"Whether a person answers the board's pen or the lead does: `person` (the default) needs a keyboard for every sign, land and decision, `lead` lets the lead run unattended. `bytefly.json` `team.pen.authority`.",
			source: "bytefly",
			kind: "enum",
			fallback: DEFAULT_AUTHORITY,
			options: [
				{ value: "person", label: "A person signs" },
				{ value: "lead", label: "The lead signs for itself" },
			],
			config: { section: "team", path: ["pen", "authority"] },
		},
		{
			id: "team.names",
			group: "Team",
			label: "Names",
			description:
				"Who is on the team, comma separated: the footer draws a session's name only when it is one of these, and a session with no name of its own draws the first free one; empty means no names at all. `bytefly.json` `team.names`.",
			source: "bytefly",
			kind: "text",
			fallback: DEFAULT_TEAM_CONFIG.names.join(","),
			json: "list",
			options: [],
			maxLength: MAX_NAMES_LENGTH,
			validation: {
				kind: "list",
				maxItems: MAX_TEAMMATES,
				maxItemLength: MAX_LABEL,
				unique: true,
			},
			emptyLabel: "(no one)",
			config: { section: "team", path: ["names"] },
		},
	],
};
