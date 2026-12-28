/**
 * Every action-shaped tool publishes one flat parameter object and one table saying which action
 * reads which field. That pair is the stray-field refusal's contract; this suite holds both
 * directions so a field cannot be published unclaimed, and an action cannot claim a field the
 * schema never offers.
 */

import { describe, expect, test } from "bun:test";
import { CODE_FIELDS, CodeParams } from "./code/schema.ts";
import { JOB_FIELDS, JobParams } from "./job/schema.ts";
import { MemoryParams } from "./memory/schema.ts";
import { ACTION_FIELDS } from "./memory/types.ts";
import { PLAN_FIELDS } from "./plan/doc/verbs.ts";
import { PlanParams } from "./plan/tools/register.ts";
import { TODO_FIELDS, TodoParams } from "./todo/schema.ts";
import { GitParams } from "./git/tool.ts";
import { GIT_VERBS } from "../lib/host/policy/verbs.ts";
import { WORKTREE_FIELDS, WorktreeParams } from "./git/worktree/tools.ts";

interface SchemaLike {
	properties?: Record<string, { enum?: unknown }>;
}

const CASES = [
	{ name: "code", schema: CodeParams, fields: CODE_FIELDS },
	{ name: "job", schema: JobParams, fields: JOB_FIELDS },
	{ name: "memory", schema: MemoryParams, fields: ACTION_FIELDS },
	{ name: "plan", schema: PlanParams, fields: PLAN_FIELDS },
	{ name: "git", schema: GitParams, fields: GIT_VERBS.fields },
	{ name: "worktree", schema: WorktreeParams, fields: WORKTREE_FIELDS },
	{ name: "todo", schema: TodoParams, fields: TODO_FIELDS },
] as const;

function schemaFields(schema: unknown): Set<string> {
	const properties = (schema as SchemaLike).properties ?? {};
	return new Set(Object.keys(properties).filter((key) => key !== "action"));
}

function publishedActions(schema: unknown): string[] {
	const action = (schema as SchemaLike).properties?.action;
	return Array.isArray(action?.enum) ? action.enum.filter((value): value is string => typeof value === "string") : [];
}

function claimedFields(fields: Readonly<Record<string, readonly string[]>>): Set<string> {
	return new Set(Object.values(fields).flat());
}

describe("the action field tables and their schemas", () => {
	for (const { name, schema, fields } of CASES) {
		test(`${name}: every published field is claimed by an action, and no action claims a missing field`, () => {
			const properties = schemaFields(schema);
			const claimed = claimedFields(fields);
			expect(
				[...claimed].filter((field) => !properties.has(field)),
				`${name} claims missing fields`,
			).toEqual([]);
			expect(
				[...properties].filter((field) => !claimed.has(field)),
				`${name} publishes unclaimed fields`,
			).toEqual([]);
		});

		test(`${name}: the field table covers exactly the published action enum`, () => {
			const actions = publishedActions(schema);
			expect(actions.length).toBeGreaterThan(0);
			expect(Object.keys(fields).sort()).toEqual([...actions].sort());
		});
	}
});
