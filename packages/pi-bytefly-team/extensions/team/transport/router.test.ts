import { describe, expect, test } from "bun:test";
import type { BoardWire } from "../card/view.ts";
import { type BoardRouterContext, handleBoardRequest } from "./router.ts";
import type { PageView } from "../view/page.ts";

const SNAPSHOT = { sig: "s1", repo: "</script>", lanes: [] } as unknown as BoardWire;

function context(overrides: Partial<BoardRouterContext> = {}): BoardRouterContext {
	return {
		read: () => true,
		hosts: () => ["localhost"],
		page: async (view) => `page:${view}`,
		script: "client",
		css: ".board{}",
		deskScript: "desk module",
		view: async () => SNAPSHOT,
		...overrides,
	};
}

const PAGE_HEADERS = { host: "localhost" };

describe("the board page request", () => {
	test("serves the lazy desk script before the token guard", async () => {
		const response = await handleBoardRequest(context({ read: () => false }), "GET", "/desk.js", PAGE_HEADERS);
		expect(response.status).toBe(200);
		expect(response.body).toBe("desk module");
	});

	test("serves the shared kit modules before the token guard", async () => {
		const seen: string[] = [];
		const response = await handleBoardRequest(
			context({
				read: () => false,
				page: async (view) => {
					seen.push(view);
					return "shell";
				},
			}),
			"GET",
			"/kit/base.js",
			PAGE_HEADERS,
		);
		expect(response.status).toBe(200);
		expect(response.headers["Content-Type"]).toContain("javascript");
		expect(String(response.body)).toContain("export function pageBase");
		expect(seen).toEqual([]);
	});

	test("hands the initial snapshot to the page for an island", async () => {
		const seen: Array<{ view: PageView; snapshot: BoardWire | undefined }> = [];
		const response = await handleBoardRequest(
			context({
				page: async (view, snapshot) => {
					seen.push({ view, snapshot });
					return "shell";
				},
			}),
			"GET",
			"/?view=mails&token=t",
			PAGE_HEADERS,
		);
		expect(response.status).toBe(200);
		expect(response.body).toBe("shell");
		expect(seen).toEqual([{ view: "mails", snapshot: SNAPSHOT }]);
	});

	test("serves the shell without an island when the snapshot cannot be read", async () => {
		const seen: Array<BoardWire | undefined> = [];
		const response = await handleBoardRequest(
			context({
				view: async () => {
					throw new Error("unreadable board");
				},
				page: async (_view, snapshot) => {
					seen.push(snapshot);
					return "shell";
				},
			}),
			"GET",
			"/",
			PAGE_HEADERS,
		);
		expect(response.status).toBe(200);
		expect(response.body).toBe("shell");
		expect(seen).toEqual([undefined]);
	});

	test("still refuses the page without this page's token", async () => {
		let called = false;
		const response = await handleBoardRequest(
			context({
				read: () => false,
				page: async () => {
					called = true;
					return "shell";
				},
			}),
			"GET",
			"/",
			PAGE_HEADERS,
		);
		expect(response.status).toBe(403);
		expect(called).toBe(false);
	});
});
