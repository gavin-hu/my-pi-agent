/**
 * The session label a memory note is attributed to comes from the round's own team root —
 * `repos/<id>/team/members` — not from the legacy flat `session-bus/<key>` spelling.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { SessionRecord } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
import { busLabelFor } from "./store.ts";

const KEY = "0123456789ab";

describe("the memory bus label", () => {
	let base = "";
	let cwd = "";
	let agentDir = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-memory-label-"));
		cwd = join(base, "repo");
		agentDir = join(base, "agent");
		mkdirSync(cwd, { recursive: true });
		mkdirSync(agentDir, { recursive: true });
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	function piFailingGit(): Pick<ExtensionAPI, "exec"> {
		return {
			exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
		} as unknown as Pick<ExtensionAPI, "exec">;
	}

	test("reads the label from repos/<id>/team/members", async () => {
		const teamDir = join(agentDir, "repos", `local-${KEY}`, "team");
		const members = join(teamDir, "members");
		mkdirSync(members, { recursive: true });
		const record: SessionRecord = {
			id: "s-1",
			label: "billing-core",
			pid: 1,
			cwd,
			repoRoot: cwd,
			mode: "tui",
			startedAt: 1,
			lastSeen: 2,
		};
		writeFileSync(join(members, `${storedName(record.id)}.json`), JSON.stringify(record));

		const label = await busLabelFor(piFailingGit(), "s-1", cwd, {
			agentDir,
			repo: { root: cwd, key: KEY, fromGit: true },
		});
		expect(label).toBe("billing-core");
	});

	test("answers undefined when the round refuses the directory", async () => {
		const label = await busLabelFor(piFailingGit(), "s-1", cwd, {
			agentDir,
			repo: { root: cwd, key: KEY, fromGit: false },
		});
		expect(label).toBeUndefined();
	});
});
