/**
 * A review a capture can photograph (dev tooling).
 *
 * The plan shot needs two things the shipped review does not do on its own: a store
 * that keeps a write in memory instead of on disk, and a draft that is in the tab
 * before the client boots. Chrome, the arg parsing, and the readiness condition stay
 * in `plan-review.ts`; this module is the state the frame needs.
 *
 * A capture's store is not a test double: it accepts one write and serves the
 * result, while every other write still refuses, so nothing can be written to
 * disk by a screenshot.
 */

import { basename } from "node:path";
import { planBlocks } from "@gavin-hu/pi-bytefly/extensions/plan/blocks.ts";
import { planDigest, reviewText } from "@gavin-hu/pi-bytefly/extensions/plan/doc/digest.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/extensions/plan/ledger.ts";
import { composeSchemaTwo } from "@gavin-hu/pi-bytefly/extensions/plan/plan-compose.ts";
import { withPlanNotes } from "@gavin-hu/pi-bytefly/extensions/plan/plan-note.ts";
import { PlanStore, StoredPlan } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";

/** The comment a `--post` capture writes, so the frame names what it shows. */
export const POST_COMMENT = "Posted from this link.";

/** The client's own storage key for the unsaved draft of one tab. */
const DRAFT_KEY = "bf-review-draft";

/** A plan as the store serves it, with a byte count that follows the content. */
export function storedPlan(content: string, path: string): StoredPlan {
	return {
		path,
		relativePath: basename(path),
		content,
		bytes: Buffer.byteLength(content, "utf-8"),
	};
}

/**
 * A `PlanStore` that serves one plan and keeps feedback in memory. The capture
 * writes through the real `/api/comment` route, so this is what makes a posted
 * comment visible in the frame without touching the disk.
 */
export function captureStore(plan: StoredPlan): { store: PlanStore; content: () => string } {
	let content = plan.content;
	const readOnly = async (): Promise<never> => {
		throw new Error("the screenshot store is read-only");
	};
	const current = (): StoredPlan => storedPlan(content, plan.path);
	return {
		store: {
			dirFor: readOnly,
			write: readOnly,
			remove: readOnly,
			setApproval: readOnly,
			close: readOnly,
			markSteps: readOnly,
			markChecks: readOnly,
			read: async () => current(),
			index: async () => [],
			takeNotice: () => undefined,
			saveFeedback: async (_cwd: string, _path: string, notes: readonly PlanNote[]): Promise<StoredPlan> => {
				content = withPlanNotes(content, notes);
				return current();
			},
		},
		content: () => content,
	};
}

/** The first block's source line: where a capture's own comment anchors. */
export function anchorOf(content: string): number {
	return planBlocks(content)[0]?.start ?? 0;
}

/**
 * The sample as the tool would have saved it: the body, then the ledger `write` would have appended.
 *
 * A sample is a document a person edits, and a plan file is a body plus a ledger, so the capture
 * composes it through the writer's own composer rather than taking a hand-written block nobody can keep
 * in step with the words. A sample that does not compose is reported with the refusal `write` would
 * have given, not photographed with an empty frame.
 */
export function samplePlan(content: string, path: string): StoredPlan {
	const composed = composeSchemaTwo({ content });
	if (!composed.ok) throw new Error(`${path}: ${composed.message}`);
	return storedPlan(sampleNotes(composed.text), path);
}

/**
 * The notes the sample plan carries, so a capture photographs a review rather than a bare document.
 *
 * A note is a ledger record now — the `> [!REVIEW]` block a sample used to spell is a quote — so the
 * three live here, with fixed instants, instead of in the document a person reads. Two are open and
 * one is settled: that is the shape the notes column has to draw.
 */
export function sampleNotes(content: string): string {
	return withPlanNotes(content, [
		{
			at: "2026-12-09T09:12:00.000Z",
			section: "context",
			quote: "the table the process fetches at startup",
			text: "Age the cache by the provider's `updatedAt` field rather than the fetch time, so an unchanged table is not refetched daily.",
		},
		{
			at: "2026-12-09T09:41:00.000Z",
			section: "risks",
			text: "The stale refresh has to be cancellable, or a slow provider keeps the process alive after the reply is already on screen.",
		},
		{
			at: "2026-12-09T10:02:00.000Z",
			section: "contracts",
			quote: "A record whose `version` this build does not know is a miss, never a default.",
			text: "A cache written by an unknown version should be discarded outright; treating it as a miss leaves a half-parsed table on disk for the next start.",
			resolved: true,
			outcome: {
				state: "declined",
				reason: "a miss is the discard: the next start reads the bundled table and rewrites the file",
			},
		},
	]);
}

/**
 * An init script that puts one unsaved comment in the tab's draft before the
 * client boots, keyed on the `rev` the server will render for this plan — the same
 * record and key the page writes itself, so the restore path is the shipped one.
 */
export function draftSeed(content: string, comment: string): string {
	const record = JSON.stringify({
		rev: planDigest(reviewText(content)),
		notes: [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				text: comment,
				line: anchorOf(content),
			},
		],
	});
	return `try { window.sessionStorage.setItem(${JSON.stringify(DRAFT_KEY)}, ${JSON.stringify(record)}); } catch (error) {}`;
}
