/**
 * The team pack's policy contribution: the `card` and `team` effect rows and their action tables.
 *
 * Base policy knows neither tool; when this pack is loaded, its contribution makes the round's reads
 * `none` and its writes `record`, and lets the tree-work question follow `card land` and `card present`.
 */

import type { PolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { isReadAction } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { CARD_TOOL, TEAM_TOOL } from "./tool/names.ts";
import { CARD_VERBS, TEAM_VERBS } from "./tool/verbs.ts";

export const TEAM_POLICY: PolicyContribution = {
	effects: {
		[TEAM_TOOL]: {
			class: "record",
			byAction: (raw) => (isReadAction(TEAM_VERBS, raw) ? "none" : "record"),
		},
		[CARD_TOOL]: {
			class: "record",
			byAction: (raw) => (isReadAction(CARD_VERBS, raw) ? "none" : "record"),
		},
	},
	verbs: [CARD_VERBS, TEAM_VERBS],
};
