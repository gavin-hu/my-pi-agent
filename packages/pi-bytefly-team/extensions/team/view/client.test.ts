/**
 * The served board scripts: both modules parse before a browser ever receives them.
 */

import { describe, expect, test } from "bun:test";
import { BOARD_CLIENT_JS, BOARD_DESK_JS } from "./client.ts";

describe("the board client scripts", () => {
	test("the entry and the desk module parse as modules", () => {
		expect(() => new Function(BOARD_CLIENT_JS.replace(/^import .*$/gm, ""))).not.toThrow();
		expect(() => new Function(BOARD_DESK_JS.replace(/^import .*$/gm, ""))).not.toThrow();
	});
});
