/**
 * Structured output for the `plan` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers: the four verbs' answers, the notes a
 * review carried, and a refusal's verb and reason.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { NOTE_INTENT_IDS, NOTE_OUTCOMES, NOTE_SCOPES } from "@gavin-hu/pi-bytefly/lib/record/plans/note.ts";
import { PLAN_SECTIONS } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { PLAN_ACTIONS } from "./runtime.ts";
import { PRESENT_ANSWERS, PRESENT_REFUSAL_REASONS, type PlanDetails } from "./types.ts";

const PlanNoteResult = Type.Object({
	at: Type.String(),
	section: StringEnum(PLAN_SECTIONS.map((row) => row.id)),
	quote: Type.Optional(Type.String()),
	text: Type.String(),
	intent: Type.Optional(StringEnum(NOTE_INTENT_IDS)),
	scope: Type.Optional(StringEnum(NOTE_SCOPES)),
	outcome: Type.Optional(
		Type.Object({
			state: StringEnum(NOTE_OUTCOMES),
			rev: Type.Optional(Type.String()),
			reason: Type.Optional(Type.String()),
		}),
	),
	resolved: Type.Optional(Type.Boolean()),
	draft: Type.Optional(Type.Boolean()),
});

const PresentRefusalResult = Type.Object({
	reason: StringEnum(PRESENT_REFUSAL_REASONS),
	message: Type.String(),
});

const PublishedResult = Type.Object({
	rev: Type.String(),
	url: Type.String(),
});

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const PlanToolResult = Type.Union([
	Type.Object({
		action: StringEnum(["enter"] as const),
		entered: Type.Boolean(),
		already: Type.Optional(Type.Boolean()),
		unavailable: Type.Optional(Type.Boolean()),
		error: Type.Optional(Type.String()),
	}),
	Type.Object({
		action: StringEnum(["write"] as const),
		path: Type.String(),
		relativePath: Type.String(),
		bytes: Type.Integer(),
	}),
	Type.Object({
		action: StringEnum(["present"] as const),
		answer: Type.Optional(StringEnum(PRESENT_ANSWERS)),
		signed: Type.Optional(Type.Boolean()),
		refusal: Type.Optional(PresentRefusalResult),
		plan: Type.String(),
		planPath: Type.Optional(Type.String()),
		relativePath: Type.Optional(Type.String()),
		refinement: Type.Optional(Type.String()),
		notes: Type.Optional(Type.Array(PlanNoteResult)),
		published: Type.Optional(PublishedResult),
		error: Type.Optional(Type.String()),
	}),
	Type.Object({
		action: StringEnum(["exit"] as const),
		exited: Type.Boolean(),
	}),
	Type.Object({
		refused: StringEnum([...PLAN_ACTIONS, "unknown"] as const),
		error: Type.String(),
	}),
]);

function noteContent(note: PlanNote): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		at: note.at,
		section: note.section,
		text: note.text,
	};
	if (note.quote !== undefined) content.quote = note.quote;
	if (note.intent !== undefined) content.intent = note.intent;
	if (note.scope !== undefined) content.scope = note.scope;
	if (note.outcome !== undefined) {
		const outcome: Record<string, JsonValue> = { state: note.outcome.state };
		if (note.outcome.rev !== undefined) outcome.rev = note.outcome.rev;
		if (note.outcome.reason !== undefined) outcome.reason = note.outcome.reason;
		content.outcome = outcome;
	}
	if (note.resolved !== undefined) content.resolved = note.resolved;
	if (note.draft === true) content.draft = true;
	return content;
}

/** JSON-safe mirror of the details for `structuredContent`. */
export function toPlanStructured(details: PlanDetails): Record<string, JsonValue> {
	if ("refused" in details) return { refused: details.refused, error: details.error };
	switch (details.action) {
		case "enter": {
			const content: Record<string, JsonValue> = {
				action: "enter",
				entered: details.entered,
			};
			if (details.already !== undefined) content.already = details.already;
			if (details.unavailable !== undefined) content.unavailable = details.unavailable;
			return content;
		}
		case "write":
			return {
				action: "write",
				path: details.path,
				relativePath: details.relativePath,
				bytes: details.bytes,
			};
		case "present": {
			const content: Record<string, JsonValue> = { action: "present", plan: details.plan };
			if (details.answer !== undefined) content.answer = details.answer;
			if (details.signed !== undefined) content.signed = details.signed;
			if (details.refusal !== undefined) {
				content.refusal = { reason: details.refusal.reason, message: details.refusal.message };
			}
			if (details.planPath !== undefined) content.planPath = details.planPath;
			if (details.relativePath !== undefined) content.relativePath = details.relativePath;
			if (details.refinement !== undefined) content.refinement = details.refinement;
			if (details.notes !== undefined) content.notes = details.notes.map(noteContent);
			if (details.published !== undefined) {
				content.published = { rev: details.published.rev, url: details.published.url };
			}
			return content;
		}
		case "exit":
			return { action: "exit", exited: details.exited };
	}
}
