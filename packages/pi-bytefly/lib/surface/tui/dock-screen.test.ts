/**
 * The docked list screen's footer: a failed verb lands in `bad` ink, a neutral
 * notice keeps `meta`, and a notice clears on the next key in both list and
 * detail modes.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { DockListScreen, type DetailContents } from "./dock-screen.ts";
import type { ScreenHint } from "./frame.ts";
import { type Verb } from "./verbs.ts";

interface Row {
	readonly id: string;
	readonly label: string;
}

/** An identity theme that records the token each painted run asked for. */
function recording(): { theme: Theme; tokens: string[] } {
	const tokens: string[] = [];
	const theme = {
		fg: (token: string, text: string) => {
			tokens.push(token);
			return text;
		},
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
	return { theme, tokens };
}

class TestScreen extends DockListScreen<Row> {
	constructor(
		theme: Theme,
		private readonly rowsValue: readonly Row[],
		verbs: readonly Verb<Row, undefined>[],
	) {
		super({
			theme,
			title: "Test",
			detailTitle: "Detail",
			emptyList: "No rows.",
			emptyDetail: "Nothing to read.",
			requestRender: () => {},
			onClose: () => {},
			fallback: 10,
		});
		this.verbs = verbs;
	}

	private readonly verbs: readonly Verb<Row, undefined>[];
	/** How many times this screen has been asked for its rows, to pin one read per render. */
	reads = 0;

	protected rows(): readonly Row[] {
		this.reads += 1;
		return this.rowsValue;
	}

	protected idOf(row: Row): string {
		return row.id;
	}

	protected rowLine(row: Row): string {
		return row.label;
	}

	protected detailBlock(): readonly string[] {
		return [];
	}

	protected listHints(): ScreenHint[] {
		return ["Esc close", "Enter open"];
	}

	protected detailHints(): ScreenHint[] {
		return ["Esc back", "j/k scroll"];
	}

	protected detailFor(row: Row): DetailContents {
		return { title: row.label, lines: ["line one", "line two"], tail: false };
	}

	protected handleVerb(key: string, row: Row | undefined): void {
		this.pressVerb(this.verbs, key, row, undefined);
	}
}

function fixture(verbs: readonly Verb<Row, undefined>[]): {
	component: TestScreen;
	tokens: string[];
	render: (width?: number) => string;
} {
	const { theme, tokens } = recording();
	const component = new TestScreen(theme, [{ id: "a", label: "alpha" }], verbs);
	return {
		component,
		tokens,
		render: (width = 60) =>
			component
				.render(width)
				.join("\n")
				.replace(/\u001b\[[0-9;]*m/gu, ""),
	};
}

/** Let pending promise continuations run, without a real timer. */
async function flush(): Promise<void> {
	for (let index = 0; index < 8; index++) await Promise.resolve();
}

describe("DockListScreen footer", () => {
	test("clears a notice on the next key in list and detail modes", () => {
		const f = fixture([]);
		f.component.notify("list notice");
		expect(f.render()).toContain("list notice");
		f.component.handleInput("j");
		expect(f.render()).not.toContain("list notice");
		expect(f.render()).toContain("Esc close");

		f.component.handleInput("\r");
		f.component.notify("detail notice");
		expect(f.render()).toContain("detail notice");
		f.component.handleInput("j");
		expect(f.render()).not.toContain("detail notice");
		expect(f.render()).toContain("Esc back");
	});

	test("reads rows once per list render and once per detail render", () => {
		const f = fixture([]);
		f.component.render(60);
		expect(f.component.reads).toBe(1);

		f.component.handleInput("\r");
		f.component.reads = 0;
		f.component.render(60);
		expect(f.component.reads).toBe(1);
	});

	test("backs out of detail mode on Ctrl+C without closing the screen", () => {
		const f = fixture([]);
		f.component.handleInput("\r");
		expect(f.render()).toContain("Esc back");
		f.component.handleInput("\u0003");
		const back = f.render();
		expect(back).toContain("Esc close");
		expect(back).not.toContain("Esc back");
	});

	test("preserves an earlier subtitle when a polled update omits it", () => {
		const f = fixture([]);
		f.component.handleInput("\r");
		f.component.setDetail({ title: "alpha", lines: ["fresh"], subtitle: "polled source" });
		expect(f.render()).toContain("polled source");
		f.component.setDetail({ title: "alpha", lines: ["newer"] });
		const rendered = f.render();
		expect(rendered).toContain("polled source");
		expect(rendered).toContain("newer");
	});

	test("paints a failed verb in bad ink and a neutral say in meta", async () => {
		const failed = fixture([
			{
				key: "x",
				hint: () => "stop",
				press: () => ({
					kind: "run",
					run: async () => {
						throw new Error("stopped early");
					},
				}),
			},
		]);
		failed.component.handleInput("x");
		await flush();
		failed.tokens.length = 0;
		expect(failed.render()).toContain("stopped early");
		expect(failed.tokens).toContain("error");

		const said = fixture([{ key: "x", hint: () => "stop", press: () => ({ kind: "say", text: "nothing to do" }) }]);
		said.component.handleInput("x");
		said.tokens.length = 0;
		expect(said.render()).toContain("nothing to do");
		expect(said.tokens).toContain("muted");
		expect(said.tokens).not.toContain("error");
	});
});
