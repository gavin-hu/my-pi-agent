/**
 * The `/browse` command's own surface: what it registers, how it reports, and what it
 * opens. Split out of `transport/router.test.ts` when that suite passed the size bar —
 * the command is one capability, the loopback transport another.
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { tempDir, useEnv } from "../../../../../test/helpers/env.ts";
import { createFakePi, emit } from "../../../../../test/helpers/fakes.ts";
import {
	fileBrowseCtx,
	makeFixture,
	runCommand,
	type Fixture,
} from "../../../../../test/helpers/fixtures/file-browse.ts";
import { recordingLaunch } from "../../../../../test/helpers/launcher.ts";
import { waitFor } from "../../../../../test/helpers/process.ts";

import { browseDoor } from "./browse.ts";
import type { Page, PageOptions, PageOutcome } from "../page.ts";

// The opener's switch lives in `serve`, read from the agent directory as well as the project: an isolated one keeps a developer's global `serve.autoOpen` out of the suite.
const agentDir = tempDir("pi-agent-");
const env = useEnv({ [ENV_ROOT]: undefined, PI_CODING_AGENT_DIR: agentDir });
afterAll(() => {
	env.restore();
	rmSync(agentDir, { recursive: true, force: true });
});

let fixture: Fixture | undefined;

afterEach(() => {
	fixture?.remove();
	fixture = undefined;
});

function fakeServer(root: string): PageOutcome {
	return {
		kind: "served",
		page: {
			url: "http://127.0.0.1:4321/code/",
			base: "/code",
			origin: "http://127.0.0.1:4321",
			port: 4321,
			root,
			reroot: () => {},
			close: async () => {},
		},
	};
}

/** The page a fake result carries, for a case that only needs one field of it. */
function servedOf(result: PageOutcome): Page {
	if (result.kind !== "served") throw new Error(result.reason);
	return result.page;
}

const noOpen = () => {};

describe("browse command", () => {
	test("registers /browse and completes its subcommands", () => {
		const { pi, commands } = createFakePi();
		browseDoor(pi);
		expect(commands.has("browse")).toBe(true);
		const complete = (prefix: string): string[] =>
			(commands.get("browse").getArgumentCompletions(prefix) ?? []).map((item: { label: string }) => item.label);
		expect(complete("")).toEqual(["status", "stop"]);
		expect(complete("stat")).toEqual(["status"]);
		expect(complete("status ")).toEqual([]);
	});

	test("reports not running before a start", async () => {
		const { pi } = createFakePi();
		browseDoor(pi);
		const { ctx, notifications } = fileBrowseCtx("/tmp/repo");
		await runCommand(pi, "browse", "status", ctx);
		expect(notifications.at(-1)?.message).toContain("not running");
	});

	test("opens the page again when one is already served for the same root", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		const opened: string[] = [];
		let closes = 0;
		let creates = 0;
		browseDoor(pi, {
			createServer: async () => {
				creates += 1;
				return {
					kind: "served",
					page: { ...servedOf(fakeServer(fixture!.root)), close: async () => void closes++ },
				};
			},
			open: (url) => {
				opened.push(url);
			},
		});
		const { ctx, notifications } = fileBrowseCtx(fixture.root);

		await runCommand(pi, "browse", "", ctx);
		await runCommand(pi, "browse", "", ctx);

		// A second `/browse` shows the page it already serves instead of only naming it.
		expect(opened).toEqual(["http://127.0.0.1:4321/code/browse", "http://127.0.0.1:4321/code/browse"]);
		expect(notifications.at(-1)?.message).toContain("already running");
		expect(creates).toBe(1);
		expect(closes).toBe(0);
	});

	test("opens the tree's own address even while the page is serving a diff", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		const opened: string[] = [];
		browseDoor(pi, {
			open: (url) => void opened.push(url),
			// One page, two drawings: `url` is the diff's comparison once a review is open, and a door
			// that took it would open the other drawing and report it as the tree's.
			createServer: async () => ({
				kind: "served",
				page: {
					...servedOf(fakeServer(fixture!.root)),
					url: "http://127.0.0.1:4321/code/review/new?from=main&to=HEAD",
				},
			}),
		});
		const { ctx, notifications } = fileBrowseCtx(fixture.root);

		await runCommand(pi, "browse", "", ctx);
		expect(opened).toEqual(["http://127.0.0.1:4321/code/browse"]);
		// The status line names the same address, so a person reading it pastes the tree's.
		await runCommand(pi, "browse", "status", ctx);
		expect(notifications.at(-1)?.message).toContain("at http://127.0.0.1:4321/code/browse");
		await runCommand(pi, "browse", "stop", ctx);
	});

	test("starts, opens the browser, reports status, and stops", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		const opened: string[] = [];
		let closes = 0;
		browseDoor(pi, {
			createServer: async () => ({
				kind: "served",
				page: { ...servedOf(fakeServer(fixture!.root)), close: async () => void closes++ },
			}),
			open: (url) => {
				opened.push(url);
			},
		});
		const { ctx, notifications } = fileBrowseCtx(fixture.root);

		await runCommand(pi, "browse", "", ctx);
		expect(opened).toEqual(["http://127.0.0.1:4321/code/browse"]);
		expect(notifications.at(-1)?.message).toContain("4321");

		await runCommand(pi, "browse", "status", ctx);
		expect(notifications.at(-1)?.message).toContain("4321");

		await runCommand(pi, "browse", "stop", ctx);
		expect(closes).toBe(1);
		expect(notifications.at(-1)?.message).toContain("stopped");
	});

	test("names the launcher's reason when no tab opened, and keeps the page", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		const { launch, child } = recordingLaunch();
		browseDoor(pi, { createServer: async () => fakeServer(fixture!.root), launch });
		const { ctx, notifications } = fileBrowseCtx(fixture.root);

		await runCommand(pi, "browse", "", ctx);
		child.fail('Executable not found in $PATH: "xdg-open"');

		// The page is served and its URL was already printed; what was missing is why no tab came.
		expect(notifications.at(-1)).toEqual({
			message:
				'browse: could not open the browser (Executable not found in $PATH: "xdg-open") — open http://127.0.0.1:4321/code/browse',
			level: "warning",
		});
		await runCommand(pi, "browse", "stop", ctx);
	});

	test("honours serve.autoOpen: the URL is the page, and no launcher is asked", async () => {
		fixture = makeFixture();
		mkdirSync(join(fixture.root, ".pi"), { recursive: true });
		writeFileSync(join(fixture.root, ".pi", "bytefly.json"), JSON.stringify({ serve: { autoOpen: false } }));
		const { pi } = createFakePi();
		const { launch, calls } = recordingLaunch();
		browseDoor(pi, { createServer: async () => fakeServer(fixture!.root), launch });
		const { ctx, notifications } = fileBrowseCtx(fixture.root);

		await runCommand(pi, "browse", "", ctx);

		expect(calls).toEqual([]);
		expect(notifications.map((note) => note.message)).toContain(
			`browse: ${realpathSync(fixture.root)} at http://127.0.0.1:4321/code/browse`,
		);
		await runCommand(pi, "browse", "stop", ctx);
	});

	test("closes the server on session shutdown", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		let closes = 0;
		browseDoor(pi, {
			open: noOpen,
			createServer: async () => ({
				kind: "served",
				page: { ...servedOf(fakeServer(fixture!.root)), close: async () => void closes++ },
			}),
		});
		const { ctx } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "", ctx);
		await emit(pi, "session_shutdown", {}, ctx);
		await waitFor(() => closes === 1);
	});

	test("reports the reason the session's server refused the page", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		browseDoor(pi, {
			open: noOpen,
			// The one way a mount is refused: the prefix is another page's.
			createServer: async () => ({ kind: "refused", reason: "the serve extension is not loaded" }),
		});
		const { ctx, notifications } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "", ctx);
		expect(notifications.at(-1)?.level).toBe("error");
		expect(notifications.at(-1)?.message).toContain("serve extension is not loaded");
	});

	test("opens the file a target names on its own page", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		const opened: string[] = [];
		let served = "";
		browseDoor(pi, {
			open: (url) => void opened.push(url),
			createServer: async (options: PageOptions) => {
				served = options.root;
				return fakeServer(options.root);
			},
		});
		const { ctx } = fileBrowseCtx(fixture.root);

		// The editor's @ completion keeps the `@` and its quotes in the text it writes.
		await runCommand(pi, "browse", '@"sub/b.md"', ctx);

		// The root stays the working directory, so the sidebar is the project the file lives in.
		expect(served).toBe(realpathSync(fixture.root));
		expect(opened).toEqual(["http://127.0.0.1:4321/code/view/sub/b.md"]);
		await runCommand(pi, "browse", "stop", ctx);
	});

	test("opens a file page against the root it already serves", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		const opened: string[] = [];
		browseDoor(pi, { createServer: async () => fakeServer(fixture!.root), open: (url) => void opened.push(url) });
		const { ctx } = fileBrowseCtx(fixture.root);

		await runCommand(pi, "browse", "", ctx);
		// A file in that same tree is a page to show, not a reason to restart the server.
		await runCommand(pi, "browse", "@a.txt", ctx);

		expect(opened).toEqual(["http://127.0.0.1:4321/code/browse", "http://127.0.0.1:4321/code/view/a.txt"]);
		await runCommand(pi, "browse", "stop", ctx);
	});

	test("refuses a target that is not there", async () => {
		fixture = makeFixture();
		const { pi } = createFakePi();
		browseDoor(pi, { createServer: async () => fakeServer(fixture!.root), open: noOpen });
		const { ctx, notifications } = fileBrowseCtx(fixture.root);
		await runCommand(pi, "browse", "@nope-missing", ctx);
		// The refusal names the path the person wrote, without the `@` the completion added.
		expect(notifications.at(-1)).toEqual({
			level: "error",
			message: "browse: nope-missing is not a file or folder inside the working directory",
		});
	});

	test("serves a subfolder of a root reached through a symlink", async () => {
		fixture = makeFixture();
		// A checkout under `/tmp` or `/var` is itself a symlink on macOS, so the root has to be
		// canonical before a subpath is resolved against it: the containment check reads a raw
		// root and the realpath'd candidate as an escape.
		if (!fixture.hasSymlinks) return;
		const link = join(fixture.outside, "linked-root");
		symlinkSync(fixture.root, link);
		let served = "";
		const { pi } = createFakePi();
		browseDoor(pi, {
			open: noOpen,
			createServer: async (options: PageOptions) => {
				served = options.root;
				return fakeServer(options.root);
			},
		});
		const { ctx, notifications } = fileBrowseCtx(link);
		await runCommand(pi, "browse", "sub", ctx);

		expect(notifications.at(-1)?.level).toBe("info");
		expect(served).toBe(join(fixture.root, "sub"));
	});
});
