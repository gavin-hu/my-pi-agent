/**
 * Team's answer on the neutral artifact bus: the plan store's holder and landed-artifact provider.
 *
 * Registration stays tiny — the scanner loads from the first collect that needs it — so a team
 * session that never sweeps plans pays no scanner module at registration. Both providers answer
 * only kind `plan`; other artifact kinds belong to whichever pack owns them.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { answerArtifactHeld, answerArtifactLanded } from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { PLAN_ARTIFACT_KIND } from "./kind.ts";

/** Answer held-name and historical-landing collects for plans from the round's records. */
export function registerPlanArtifactProviders(host: Pick<ExtensionAPI, "events">): void {
	answerArtifactHeld(host, PLAN_ARTIFACT_KIND, async (query) => {
		const { heldNames } = await import("./plans.ts");
		return heldNames(query.dir);
	});
	answerArtifactLanded(host, PLAN_ARTIFACT_KIND, async (query) => {
		const { landedPlans } = await import("./plans.ts");
		return landedPlans(query.dir);
	});
}
