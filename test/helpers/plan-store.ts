/**
 * A plan store on a scratch agent directory, and the files a sweep's cases need.
 *
 * Two suites sweep the same store — `prune` for the decision, `prune-round` for the read of the round
 * that decides it — and a fixture copied into both is the drift this tier exists to stop. The paths
 * are computed from the identity rules rather than asked of the resolver: a sweep that named the
 * wrong store must fail the case, not follow the code it tests.
 */

import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { repoKeyOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { writeConfig } from "./fixtures/footer.ts";

/** The id one directory's state is filed under when git names no remote or root commit. */
export function storeIdOf(cwd: string): string {
	return `local-${repoKeyOf(cwd)}`;
}

/** The plan store the `plan` tool writes: one repository's state, one directory. */
export function planStoreOf(agentDir: string, cwd: string): string {
	return join(agentDir, "repos", storeIdOf(cwd), "plans");
}

/** A plan file `days` old by `now`, written by hand so the case needs no store. */
export function writeAgedPlan(dir: string, name: string, days: number, now: number): void {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, `# ${name}\n`);
	const day = 24 * 60 * 60 * 1000;
	utimesSync(path, (now - days * day) / 1_000, (now - days * day) / 1_000);
}

/** A project document stating the plan bound a case is about. */
export function writeBound(cwd: string, plan: Record<string, unknown>): void {
	writeConfig(join(cwd, CONFIG_DIR_NAME), "bytefly.json", { plan });
}

/** The plan names the store holds now, by name, sorted so the assertion is the case's. */
export async function namesIn(dir: string): Promise<string[]> {
	const { readPlanStore } = await import("@gavin-hu/pi-bytefly/extensions/plan/retention.ts");
	return (await readPlanStore(dir)).map((entry) => entry.name).sort();
}
