/**
 * The frame a tool with no renderer of its own gets, and the fit every built-in block owes.
 *
 * `block.test.ts` holds the call side of the resolver's fallback; this is the result side,
 * and it is its own suite because that one is at its pinned height. The case is the one that
 * matters when a tool gains a renderer: the next tool must still draw, or the "no renderer"
 * path loses its only coverage in the act of drawing one of them (#742).
 *
 * The second half is the built-in states the gallery draws: their bodies are Pi's, so the
 * width is the one thing the frame owes them, and a state nobody captured is a state nobody
 * measured. It lives here rather than in a new suite because the suite manifest is another
 * card's write boundary.
 */

import { describe, expect, test } from "bun:test";
import { keyText, type ToolRenderers } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { EXPAND_KEYBINDING } from "../../../lib/surface/tui/glyphs.ts";
import { FIXTURES } from "../../../scripts/tools/fixtures/index.ts";
import { renderings } from "../../../scripts/tools/index.ts";
import { createFakePi, fakeTheme, toolRenderContext } from "../../../test/helpers/fakes.ts";
import bytefly from "../index.ts";

/** A frame's two renderers, both of which the fallback installs. */
type Frame = Required<Pick<ToolRenderers, "renderCall" | "renderResult">>;

/** The resolver bytefly registers, with no tool behind a name it does not know. */
function frame(): (toolName: string, next: () => ToolRenderers | undefined) => Frame {
	const fake = createFakePi();
	bytefly(fake.pi);
	const resolver = fake.toolRenderers[0];
	if (!resolver) throw new Error("bytefly registered no tool frame");
	// The fallback draws a call and a result for every name, so the resolver's optional
	// halves are both installed on the path this suite takes.
	return resolver as unknown as (toolName: string, next: () => ToolRenderers | undefined) => Frame;
}

/** What a block draws, without the SGR a real theme would carry. */
function plain(lines: readonly string[]): string {
	return lines.map((line) => stripTerminalSequences(line)).join("\n");
}

describe("the generic fallback", () => {
	test("a tool with no renderer still draws its call and its result", () => {
		const wrapped = frame()("mystery", () => undefined);
		const context = { ...toolRenderContext(), args: { path: "src/http.ts" } };
		const call = plain(wrapped.renderCall({ path: "src/http.ts" }, fakeTheme, context).render(80));
		const result = plain(
			wrapped
				.renderResult(
					{ content: [{ type: "text", text: "bare output" }], details: {} },
					{ expanded: false, isPartial: false },
					fakeTheme,
					context,
				)
				.render(80),
		);
		// The subject rides the call line, the way a built-in names its subject.
		expect(call).toContain("mystery");
		expect(call).toContain("src/http.ts");
		expect(result).toContain("bare output");
	});
});

/** The widths a transcript is drawn at: the gallery's, Pi's settled width, and a split pane. */
const WIDTHS = [100, 80, 40];

/** Every built-in rendering the gallery draws, built once. */
const builtins = renderings().filter((rendering) => rendering.group === "builtin");

describe("every built-in state the gallery draws", () => {
	test("the four states a session meets are fixtures", () => {
		// A state nobody captured is a state nobody measured: the gallery drew one failed
		// command and one three-line create, which is how the calls people see most stayed
		// unreviewed.
		for (const name of ["write-long", "write-overwrite", "bash-success", "bash-running"]) {
			expect(
				FIXTURES.some((fixture) => fixture.name === name && fixture.group === "builtin"),
				`${name} is a built-in state the gallery draws`,
			).toBe(true);
		}
	});

	test("a built-in block draws something and fits every width", () => {
		for (const rendering of builtins) {
			for (const width of WIDTHS) {
				const lines = rendering.lines(width);
				const where = `${rendering.name} @ ${width}`;
				expect(lines.length, where).toBeGreaterThan(0);
				expect(plain(lines).trim().length, where).toBeGreaterThan(0);
				for (const line of lines) expect(visibleWidth(line), where).toBeLessThanOrEqual(width);
			}
		}
	});
});

/** The five fixtures the gallery draws a fold on, whatever shape each hint takes. */
const FOLDING = ["write-long", "plan-exit", "read_doc", "board-gated", "subagent-many"];

describe("the key a fold hint names", () => {
	/** The chord a folded block names, read from the registry the capture installs. */
	const key = keyText(EXPAND_KEYBINDING);

	test("the capture installs the keybindings a session draws", () => {
		// Uninstalled, Pi's own renderers and this package's hints both draw a gap where the
		// key belongs — `... (200 more lines, 210 total,  to expand)` — and the committed
		// image carries it forever, because a PNG has no session to resolve it later.
		expect(key, "nothing is bound to the expand toggle").not.toBe("");
	});

	test("every hint that carries words carries the key too", () => {
		for (const rendering of renderings()) {
			for (const width of WIDTHS) {
				const text = plain(rendering.lines(width));
				if (!text.includes("to expand")) continue;
				expect(text, `${rendering.name} folds with no key at ${width}`).toContain(key);
			}
		}
	});

	test("every folding block names the key, whatever shape its hint takes", () => {
		// The rule above reads the words; `read_doc` draws the bare key after a separator and
		// no words at all, so this list is what covers a hint the text rule cannot see.
		for (const name of FOLDING) {
			const rendering = renderings().find((item) => item.name === name);
			if (!rendering) throw new Error(`${name} is not a fixture the gallery draws`);
			expect(plain(rendering.lines(100)), `${name} folds with no key`).toContain(key);
		}
	});
});
