/**
 * One run's bounded stream log: private, append-only, capped, and silent when it cannot open.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, test } from "bun:test";
import { LOG_CAP, openRunLog, runLogDir } from "./log.ts";

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-log-"));
	try {
		await run(dir);
	} finally {
		await fs.promises.rm(dir, { recursive: true, force: true });
	}
}

describe("a run's log", () => {
	test("writes under the agent dir, closes idempotently, and stops at the cap", async () => {
		await withTempDir(async (dir) => {
			const log = openRunLog(dir, "started");
			expect(log.path).toStartWith(runLogDir(dir));
			expect(log.truncated).toBe(false);
			log.write("first line\n");
			log.write("second line\n");
			log.close();
			log.close();
			log.write("after close\n");
			const text = fs.readFileSync(log.path ?? "", "utf8");
			expect(text).toBe("first line\nsecond line\n");
			expect(log.truncated).toBe(false);

			const capped = openRunLog(dir, "capped");
			capped.write("a".repeat(5 * 1024 * 1024));
			capped.write("b".repeat(4 * 1024 * 1024));
			expect(capped.truncated).toBe(true);
			capped.close();
			const size = fs.statSync(capped.path ?? "").size;
			expect(size).toBeLessThanOrEqual(LOG_CAP);
			expect(size).toBe(5 * 1024 * 1024);
		});
	});

	test("a path that cannot be opened answers a silent no-op log", async () => {
		await withTempDir(async (dir) => {
			const blocker = path.join(dir, "not-a-directory");
			await fs.promises.writeFile(blocker, "x");
			const log = openRunLog(blocker, "started");
			expect(log.path).toBeUndefined();
			expect(log.truncated).toBe(false);
			expect(() => log.write("dropped\n")).not.toThrow();
			expect(() => log.close()).not.toThrow();
		});
	});
});
