/**
 * The frame that is a whole session window (dev tooling).
 *
 * A session frame is the one picture that shows a capability where a person meets it: the
 * header above one turn, the blocks that turn drew, the rails under it, the composer, and
 * the footer at the window's bottom. It takes its content as data — `SessionFrame` — so a
 * story is a fixture rather than another hand-built window, and three stories cost three
 * data files instead of three of these.
 *
 * What the frame does not decide is geometry: a session fills the window it is given, and
 * the spare rows a short transcript leaves sit between the turn rule and the rails, where a
 * real window leaves them.
 */

import { getMarkdownTheme, VERSION } from "@earendil-works/pi-coding-agent";
import { Editor, Markdown, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { renderLine } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/render/layout.ts";
import { buildLines } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/render/lines.ts";
import type { StatusSnapshot } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/types.ts";
import { ByteflyHeader } from "@gavin-hu/pi-bytefly/extensions/bytefly/header/component.ts";
import { nameplate } from "@gavin-hu/pi-bytefly/extensions/bytefly/message/format.ts";
import { NoticeComponent } from "@gavin-hu/pi-bytefly/extensions/bytefly/notice/component.ts";
import { DEFAULT_HOST_PAD } from "@gavin-hu/pi-bytefly/extensions/bytefly/pad.ts";
import { SeparatorComponent } from "@gavin-hu/pi-bytefly/extensions/bytefly/separator/component.ts";
import { GoalWidget } from "@gavin-hu/pi-bytefly/extensions/goal/tui.ts";
import type { Goal } from "@gavin-hu/pi-bytefly/extensions/goal/types.ts";
import { TodoWidget } from "@gavin-hu/pi-bytefly/extensions/todo/widget.ts";
import type { Todo } from "@gavin-hu/pi-bytefly/extensions/todo/types.ts";
import { editorTheme } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { indentBlockLines } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import type { NoticeDetails } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { useDefaultKeybindings } from "../keybindings.ts";
import { setThemeInstance, theme } from "../theme.ts";
import { renderingFor } from "../tools/index.ts";
import { SCREEN_TUI } from "./fixtures/index.ts";

/** What one session window draws: the turn, the rails under it, and the state of the session. */
export interface SessionFrame {
	/** The footer's session: branch, directory, seat, mail, tokens, cost, model. */
	snapshot: StatusSnapshot;
	/**
	 * What is half-typed in the composer. A still has no cursor, so the frame should not
	 * pretend the line is empty: the next request is what a reader can tell about where the
	 * session is going, and it follows from the rails above it.
	 */
	input: string;
	/** What the person asked. */
	ask: string;
	/** The answer, drawn as the assistant's own prose so its inline code is styled. */
	answer: string;
	/** The tool blocks the turn draws, in order: the turn rule counts this list, not a number. */
	calls: readonly string[];
	/** The notice the turn's last block posts, when it owes one. */
	notice?: NoticeDetails;
	/** The turn rule's own facts: which turn, how long, and — unless given — how many calls. */
	turn: { number: number; durationMs: number; tools?: number };
	/** The rails under the turn, in the host's own order: the goal above the todos. */
	goal?: Goal;
	todos?: Todo[];
}

/**
 * Drop the editor's fake-cursor markers.
 *
 * `Editor` emits `ESC _pi:… BEL` sequences so a live terminal can place the cursor inside
 * its own rendering. A capture has no cursor to place, and a still must not carry them.
 */
function stripCursorMarkers(lines: readonly string[]): string[] {
	return lines.map((line) => line.replace(/\u001b_pi:[^\u0007]*\u0007/g, ""));
}

/** The composer, in the slot the host keeps between the rails and the footer. */
function editorLines(width: number, text: string): string[] {
	const editor = new Editor(SCREEN_TUI, editorTheme(theme), { paddingX: DEFAULT_HOST_PAD });
	editor.setText(text);
	editor.focused = false;
	return stripCursorMarkers(editor.render(width));
}

/** The footer block: the two lines every session frame draws at its bottom. */
function footerLines(snapshot: StatusSnapshot, width: number): string[] {
	return buildLines(snapshot, theme).map((line) => renderLine(line, width, theme));
}

/** The turn and the rails: everything between the header and the composer. */
function sessionBody(frame: SessionFrame, width: number): { lines: string[]; rails: string[] } {
	const pad = DEFAULT_HOST_PAD;
	const lines: string[] = [];

	// The user message: the nameplate the pack draws above it, then the prompt, wrapped at the
	// width the pad leaves — a real terminal wraps a long ask rather than letting it run off the
	// frame, and the widest story here is one sentence a reader types.
	const plate = nameplate(width - pad * 2);
	if (plate) lines.push(...new Markdown(plate, pad, 0, getMarkdownTheme()).render(width));
	const asked = wrapTextWithAnsi(frame.ask, Math.max(1, width - pad * 2)).map((line) =>
		`${" ".repeat(pad)}${theme.fg("text", line)}`,
	);
	lines.push("", ...asked, "");
	lines.push(...new Markdown(frame.answer, pad, 0, getMarkdownTheme()).render(width), "");

	// Each call is the tool gallery's own block, built at the width the pad leaves and placed
	// at the transcript margin: one owner for the rendering, and nothing lost to the prefix.
	for (const call of frame.calls) {
		const block = renderingFor(call);
		if (block) lines.push(...indentBlockLines(block.lines(Math.max(1, width - pad)), width, { indent: pad }), "");
	}

	// The notice is the turn's last block and the rule follows it directly: the row a gap
	// would spend is the one keeping the rails off the rule.
	if (frame.notice) lines.push(...new NoticeComponent(frame.notice, theme, pad).render(width));
	lines.push(
		...new SeparatorComponent(
			{ turn: frame.turn.number, durationMs: frame.turn.durationMs, tools: frame.turn.tools ?? frame.calls.length },
			theme,
			pad,
		).render(width),
	);

	// Goal above todo, as the host's rail order puts them, each one line at the margin the
	// widget itself draws (a rail is label-first and glyph-free).
	const rails = [
		...(frame.goal ? new GoalWidget(frame.goal, theme).render(width) : []),
		...(frame.todos ? new TodoWidget(frame.todos, theme).render(width) : []),
	];
	return { lines, rails };
}

/**
 * Draw the session: the header above one whole turn, the two rails in the editor slot, and
 * the footer at the window's bottom.
 */
export function renderSession(frame: SessionFrame, width: number, rows: number): string[] {
	setThemeInstance(theme);
	// The header resolves its help chords through these, so they are installed before it
	// renders rather than inside the body below.
	useDefaultKeybindings();
	const header = new ByteflyHeader(
		() => theme,
		() => ({ showVersion: true, halfBlocks: true, pad: DEFAULT_HOST_PAD }),
		VERSION,
	).render(width);
	const body = sessionBody(frame, width);
	// The editor, the rails, and the footer are the window's bottom — in that order, which is
	// the stack Pi keeps — so the spare rows sit between the turn rule and the rails, where a
	// short transcript leaves them.
	const editor = editorLines(width, frame.input);
	const footer = footerLines(frame.snapshot, width);
	// A blank row belongs under the header and under the footer: a real window does not run
	// its first message into the hint rows, and its bottom edge is not a line of text.
	const gaps = 2;
	const spare = rows - gaps - header.length - body.lines.length - body.rails.length - editor.length - footer.length;
	for (let i = 0; i < spare; i++) body.lines.push("");
	return [...header, "", ...body.lines, ...body.rails, ...editor, ...footer, ""];
}
