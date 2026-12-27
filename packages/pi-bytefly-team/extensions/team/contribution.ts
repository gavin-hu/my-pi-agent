/**
 * The team pack's policy contribution: the `card` and `team` effect rows and their action tables.
 *
 * Base policy knows neither tool; when this pack is loaded, its contribution makes the round's reads
 * `none` and its writes `board`, and lets the tree-work question follow `card land` and `card present`.
 */

import type { PolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { isReadAction } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { CARD_TOOL, TEAM_TOOL } from "./names.ts";
import { CARD_VERBS, TEAM_VERBS } from "./verbs.ts";

export const TEAM_POLICY: PolicyContribution = {
	effects: {
		[TEAM_TOOL]: {
			class: "board",
			byAction: (raw) => (isReadAction(TEAM_VERBS, raw) ? "none" : "board"),
		},
		[CARD_TOOL]: {
			class: "board",
			byAction: (raw) => (isReadAction(CARD_VERBS, raw) ? "none" : "board"),
		},
	},
	verbs: [CARD_VERBS, TEAM_VERBS],
};
