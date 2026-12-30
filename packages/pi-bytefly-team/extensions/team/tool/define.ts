/**
 * One verb's definition, and the surfaces derived from it.
 *
 * A tool that dispatches on `action` used to describe the same verb in several places: the parameter
 * schema, the verb table's fields/docs/kind/effect, the dispatch checks and the prompt text. This
 * module keeps one entry per verb and derives the parameter schema, the policy table, the tool
 * description and the stray-field table from that one record.
 *
 * The published parameter schema stays a flat object: Pi validates tool arguments as JSON Schema
 * and some model providers do not accept a root `anyOf`, so per-verb fields are published as optional
 * properties on the one object. The verb record still owns each field's real type and whether a
 * verb reads it; dispatch keeps the verb's own required-field checks, and the derived field table
 * gives the stray-field refusal one source.
 */

import type { TSchema } from "typebox";
import { Type } from "typebox";
import type { Verbs } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";

/** One verb's own fields, their schemas, and the policy answers the surface reads. */
export interface VerbDef<Action extends string> {
	action: Action;
	kind: "read" | "write";
	effect: "none" | "state" | "work" | "depends";
	remote?: boolean;
	doc: string;
	params: Readonly<Record<string, TSchema>>;
}

/** The table and the published schema one list of definitions derives. */
export interface VerbSurface<Action extends string> {
	verbs: Verbs<Action>;
	params: TSchema;
}

/** Stable comparison for merging a field two verbs share, so a divergent schema fails loudly. */
function sameSchema(a: TSchema, b: TSchema): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Build a tool's verb table and published parameter schema from its definitions.
 *
 * A field two verbs share must carry one schema; a second meaning belongs in a nested object (the
 * card contract does this for its rules) rather than a widened field. `action` is the one property
 * the schema adds itself.
 */
export function verbSurface<const Action extends string>(
	tool: string,
	subject: string,
	defs: readonly VerbDef<Action>[],
	actionDescription = "One of the verbs the description lists.",
): VerbSurface<Action> {
	const actions = defs.map((def) => def.action) as unknown as readonly Action[];
	const properties: Record<string, TSchema> = Object.create(null);
	for (const def of defs) {
		for (const [field, schema] of Object.entries(def.params)) {
			const prior = properties[field];
			if (prior !== undefined && !sameSchema(prior, schema)) {
				throw new Error(`${tool} field "${field}" has two schemas in its verb definitions`);
			}
			properties[field] = schema;
		}
	}
	const flat: Record<string, TSchema> = {
		action: StringEnum(actions, { description: actionDescription }),
	};
	for (const [field, schema] of Object.entries(properties)) {
		flat[field] = Type.Optional(schema);
	}
	const kind = Object.fromEntries(defs.map((def) => [def.action, def.kind]));
	const effect = Object.fromEntries(defs.map((def) => [def.action, def.effect]));
	const docs = Object.fromEntries(defs.map((def) => [def.action, def.doc]));
	const fields = Object.fromEntries(defs.map((def) => [def.action, Object.keys(def.params)]));
	const remote = defs.filter((def) => def.remote === true).map((def) => def.action);
	const verbs = {
		tool,
		subject,
		actions,
		kind,
		...(remote.length === 0 ? {} : { remote }),
		effect,
		docs,
		fields,
	} as unknown as Verbs<Action>;
	return { verbs, params: Type.Object(flat) };
}
