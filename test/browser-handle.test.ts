/**
 * A browser that dies is reported as a death, not as a case spending its own budget.
 *
 * Three full runs on two cards went red on one case at 30,000 ms — a suite that alone takes four
 * seconds — because a headless Chrome had been killed under load and the next reload of a shared
 * tab waited out the case's budget. The handle records its process's exit and the helper owns the
 * sentence, so a reviewer can tell the machine from a defect without a second run to prove it.
 *
 * Both halves are proved here without needing a starved machine: one case kills the browser on
 * purpose, the other closes it politely and checks that a shutdown is not a death — `close()`
 * kills with `SIGKILL` too, so it is the flag and not the signal that separates the two.
 *
 * A browser now belongs to a slot (`test/helpers/slots/`), so two launches in this file are two
 * browsers rather than two joins of one: the machine's `slots` is the bound, and a seat is what a
 * file spends. The last case here is what proves the second launch does not share the first's.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { findChrome } from "../scripts/capture/chrome.ts";
import { alive, browserDeath, guarded, launchBrowser, launchOwnBrowser, type TestBrowser } from "./helpers/browser.ts";

const CHROME = findChrome();

/** Every browser this file opened, so a failure mid-case still leaves nothing running. */
const opened: TestBrowser[] = [];

/** Open a browser and remember it for the teardown. */
async function open(own: boolean): Promise<TestBrowser> {
	const browser = own ? await launchOwnBrowser(CHROME) : await launchBrowser(CHROME);
	opened.push(browser);
	return browser;
}

/** How long the process gets to report its own death: a kill is fast, but the event is async. */
const EXIT_BUDGET_MS = 5_000;

describe.skipIf(CHROME === undefined)("a headless browser that dies", () => {
	afterAll(async () => {
		// A browser this file killed is already gone, so every close must resolve rather than turn a
		// clean death report into an unhandled rejection.
		for (const browser of opened) await browser.close();
	}, 30_000);

	test("names its exit instead of leaving the case to spend its budget", async () => {
		// Own the process: a handle that joined a slot cannot name a death (see the last case here), and
		// the signal asserted below is only observable from the process that spawned the child.
		const browser = await open(true);
		await browser.newPage();
		const pid = browser.pid();
		expect(typeof pid).toBe("number");
		process.kill(pid as number, "SIGKILL");
		const deadline = Date.now() + EXIT_BUDGET_MS;
		while (browser.exited() === undefined && Date.now() < deadline) await Bun.sleep(20);
		const exit = browser.exited();
		// POSIX reports the signal, Windows the code the browser went down with: the sentence is
		// built from whichever this platform answers, so the case reads the death `browserDeath`
		// writes rather than one platform's shape.
		expect(exit).toBeDefined();
		if (process.platform === "win32") expect(exit).toEqual({ code: expect.any(Number), signal: null });
		else expect(exit).toEqual({ code: null, signal: "SIGKILL" });
		const how = exit?.signal === null ? `code ${exit?.code}` : `signal ${exit?.signal}`;
		// What a suite asks at the top of a reload path, and the sentence it gets: the exit, the
		// judgement, and the one action that would change the judgement.
		expect(() => alive(browser)).toThrow(`headless browser exited (${how})`);
		expect(() => alive(browser)).toThrow(/the machine, not the case/);
		expect(() => alive(browser)).toThrow(/run it alone before calling it a defect/);
	});

	test("reports no death when the suite closes it", async () => {
		const browser = await open(false);
		await browser.newPage();
		await browser.close();
		expect(browser.exited()).toBeUndefined();
		expect(browserDeath(browser)).toBeUndefined();
		expect(() => alive(browser)).not.toThrow();
	});

	test("hands a live browser's own error back untouched", async () => {
		const browser = await open(false);
		await browser.newPage();
		// The one line in the wrapper that could regress silently: delete the fallback and every
		// live-browser failure becomes `undefined`, which no other case here would notice.
		const mine = new Error("a bad path, not a dead browser");
		await expect(guarded(browser, () => Promise.reject(mine))).rejects.toBe(mine);
	});

	test("reports the death rather than the call's error once the browser is gone", async () => {
		// Owned for the first case's reason, and for one more: killing a browser a suite shares would
		// take that suite down with this one.
		const browser = await open(true);
		await browser.newPage();
		process.kill(browser.pid() as number, "SIGKILL");
		const deadline = Date.now() + EXIT_BUDGET_MS;
		while (browser.exited() === undefined && Date.now() < deadline) await Bun.sleep(20);
		// The call's own failure is what a reload would report; the wrapper owes the death.
		await expect(guarded(browser, () => Promise.reject(new Error("connection refused")))).rejects.toThrow(
			/headless browser exited/,
		);
	});

	test("gives a second launch its own seat, not a join of the first", async () => {
		// The bound is the machine's `slots`, so a file that opens two browsers gets two: what a join
		// would mean here is the shared singleton this design deleted, and the two pids are what say
		// the second launch did not quietly share the first.
		const first = await open(false);
		const second = await open(false);
		await first.newPage();
		await second.newPage();
		expect(typeof first.pid()).toBe("number");
		expect(typeof second.pid()).toBe("number");
		expect(first.pid()).not.toBe(second.pid());
	});
});
