/**
 * The `team` tool refuses a field its action never reads.
 *
 * One flat parameter object offers every field to every action, so a `status` call carrying `to`
 * looked like a send that named a peer and was dropped in silence. The table is `TEAM_VERBS.fields`,
 * the one the description prints and the `card` half reads as a sibling, and this suite holds both
 * directions: a published field that no action claims, and a claimed field the schema does not
 * publish.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { busToolSession as session } from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { TEAM_VERBS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { TeamParams } from "./tools.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("session tool: a stray field", () => {
	test("refuses a field the action never reads, naming the action that takes it", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "lily");
		const refused = await me.tool.execute("call", { action: "status", to: "peer" }, undefined, undefined, me.ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toBe("Error: status does not act on to: `send` takes it.");
		await me.bus.stop();
	});

	test("does not refuse a field the caller left out", async () => {
		// The host's schema makes an unset field `undefined`; a codemod caller may spell it out.
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "lily");
		const result = await me.tool.execute("call", { action: "status", to: undefined }, undefined, undefined, me.ctx);
		expect(result.isError).toBeUndefined();
		await me.bus.stop();
	});

	test("names the other tool when the field is the sibling's", async () => {
		// Since #1607 the two tools are one noun to a model, so a field this verb does not read is often
		// `card`'s: a refusal that said "belongs to no action" would send the caller looking for a bug in
		// its own arguments, and the retry is one call away when the sentence names it.
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "lily");
		const refused = await me.tool.execute("call", { action: "claim", lane: "plan" }, undefined, undefined, me.ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toBe("Error: claim does not act on lane: card `list` takes it.");
		await me.bus.stop();
	});

	test("publishes no field that no action acts on, and invents none", () => {
		const published = Object.keys(TeamParams.properties).filter((field) => field !== "action");
		const claimed = new Set(Object.values(TEAM_VERBS.fields).flat());
		expect(published.filter((field) => !claimed.has(field))).toEqual([]);
		expect([...claimed].filter((field) => !published.includes(field))).toEqual([]);
	});
});
