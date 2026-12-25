import { describe, expect, test } from "bun:test";
import { createPageHolder } from "./browse.ts";

describe("the shared page's close", () => {
	test("every registered door sees the reason the page ended", async () => {
		const holder = createPageHolder();
		const seen: string[] = [];
		holder.onPageEnd((reason) => {
			seen.push(`browse:${reason}`);
		});
		const off = holder.onPageEnd((reason) => {
			seen.push(`diff:${reason}`);
		});

		await holder.stop("abandoned");
		expect(seen).toEqual(["browse:abandoned", "diff:abandoned"]);

		seen.length = 0;
		await holder.stop("stop");
		expect(seen).toEqual(["browse:stop", "diff:stop"]);

		seen.length = 0;
		await holder.release();
		expect(seen).toEqual(["browse:release", "diff:release"]);

		off();
		seen.length = 0;
		await holder.stop("stop");
		expect(seen).toEqual(["browse:stop"]);
	});
});
