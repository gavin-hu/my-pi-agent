import type { ArtifactLandedEvent } from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { PLAN_ARTIFACT_KIND } from "./kind.ts";

/**
 * The neutral landing event for a card's recorded plan, or undefined when the card records none.
 *
 * The name is the card's recorded plan spelling — a store-relative name on a new record, an older
 * absolute or `~` path on one written before names were kept — because the plan store resolves
 * either spelling through the same paths rule the card used. A landing with no plan has nothing to
 * close and emits no event.
 */
export function planArtifactLanded(
	planPath: string | undefined,
	merge: string,
	at: number,
	by?: string,
): ArtifactLandedEvent | undefined {
	const name = planPath?.trim() ?? "";
	if (name === "") return undefined;
	return {
		kind: PLAN_ARTIFACT_KIND,
		name,
		merge,
		at,
		...(by === undefined || by === "" ? {} : { by }),
	};
}
