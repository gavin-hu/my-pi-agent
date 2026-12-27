/**
 * The stale-log sweep: only files past the retention window go, under an injected clock.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, test } from "bun:test";
import { runLogDir } from "./log.ts";
import { LOG_RETENTION_DAYS, sweepQuietly } from "./prune.ts";

const DAY = 24 * 60 * 60 * 1000;

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-prune-"));
	try {
		await run(dir);
	} finally {
		await fs.promises.rm(dir, { recursive: true, force: true });
	}
}

describe("the log sweep", () => {
	test("removes only files older than the retention window", async () => {
		await withTempDir(async (dir) => {
			const logs = runLogDir(dir);
			await fs.promises.mkdir(logs, { recursive: true });
			const old = path.join(logs, "old.log");
			const fresh = path.join(logs, "fresh.log");
			await fs.promises.writeFile(old, "old");
			await fs.promises.writeFile(fresh, "fresh");
			const now = 1_800_000_000_000;
			const past = new Date(now - (LOG_RETENTION_DAYS + 1) * DAY);
			await fs.promises.utimes(old, past, past);
			const recent = new Date(now - DAY);
			await fs.promises.utimes(fresh, recent, recent);

			await sweepQuietly(dir, now);
			expect(fs.existsSync(old)).toBe(false);
			expect(fs.existsSync(fresh)).toBe(true);
		});
	});

	test("a missing log directory is the ordinary first start", async () => {
		await withTempDir(async (dir) => {
			await expect(sweepQuietly(path.join(dir, "no-agent-dir"), 1_800_000_000_000)).resolves.toBeUndefined();
		});
	});
});
