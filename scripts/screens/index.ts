/**
 * The frames the docs screenshots are drawn around (dev tooling).
 *
 * One entry per screen: an asset stem, a window title, and a renderer that builds
 * the real component around a fixture, so a capture shows the product rather than
 * a mock and a test can render every frame without a window. The capture itself
 * lives in `../capture/`, and the command that drives both is `../screenshots.ts`.
 */

import { JobListComponent } from "@gavin-hu/pi-bytefly/extensions/job/view/jobs-screen.ts";
import { MemoryPickerComponent } from "@gavin-hu/pi-bytefly/extensions/memory/view/memory-picker.ts";
import { PlanIndexComponent } from "@gavin-hu/pi-bytefly/extensions/plan/plan-index.ts";
import { PlanViewComponent } from "@gavin-hu/pi-bytefly/extensions/plan/render/tui.ts";
import { reviewModel } from "@gavin-hu/pi-bytefly/extensions/plan/review/model.ts";
import { askViaTui } from "@gavin-hu/pi-bytefly/extensions/question/view/question-screen.ts";
import { ContextComponent } from "@gavin-hu/pi-bytefly/extensions/context/view/context-report.ts";
import { RewindListComponent } from "@gavin-hu/pi-bytefly/extensions/git/rewind/view/rewind-tui.ts";
import { TodoListComponent } from "@gavin-hu/pi-bytefly/extensions/todo/view/todo-screen.ts";
import { WatchListComponent } from "@gavin-hu/pi-bytefly/extensions/job/watch/view/watch-screen.ts";
import { SessionListComponent } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/view/session-list.ts";
import { WorktreeListComponent } from "@gavin-hu/pi-bytefly/extensions/git/worktree/screen.ts";
import { StatusScreenComponent } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/view/status-screen.ts";
import { pageColors, setThemeInstance, theme } from "../theme.ts";
import { frameLines } from "./frames.ts";
import {
	BUS_BOARD,
	CONTEXT_REPORT,
	FINISH_ONE_CARD,
	HAND_PART_OF_IT_OFF,
	JOBS,
	MEMORY_CALLBACKS,
	OPEN_THE_SESSION,
	PLAN,
	PLAN_BASELINE,
	PLANS_DIR,
	PLAN_SUMMARIES,
	QUESTIONS,
	REWIND_POINTS,
	SCREEN_TUI,
	WINDOW_BOUNDS,
	noop,
	now,
	TODOS,
	WATCHES,
	WECHAT_VIEW,
	WHAT_IT_MAY_TOUCH,
	WORKTREE_SNAPSHOT,
} from "./fixtures/index.ts";
import { renderSession } from "./session.ts";

export interface Screen {
	asset: string;
	title: string;
	/**
	 * Terminal window bounds in logical points. A screen sets its own when the
	 * default window is too short for its body or one column too narrow.
	 */
	bounds?: typeof WINDOW_BOUNDS;
	/**
	 * The frame's geometry. The columns are the terminal's; the rows are a session's window
	 * it fills, or a surface's viewport — and a surface without one is measured, so its
	 * picture ends where its last line does rather than where a comment hoped.
	 */
	size?: { width: number; rows?: number };
	render(width: number, rows: number): string[];
}

export const SCREENS: Record<string, Screen> = {
	todo: {
		asset: "todo",
		title: "π - my-pi-agent · /todos",
		bounds: { left: 80, top: 80, right: 920, bottom: 350 },
		size: { width: 100, rows: 13 },
		render: (width, rows) =>
			new TodoListComponent(
				() => TODOS,
				theme,
				noop,
				noop,
				() => rows,
			).render(width),
	},
	question: {
		asset: "question",
		title: "π - my-pi-agent · question",
		// A dialog that sizes itself to the room it is given: below eighteen rows it folds the
		// options it cannot show and draws a shorter dialog, so the viewport is declared.
		size: { width: 100, rows: 18 },
		render: renderQuestion,
	},
	job: {
		asset: "job",
		title: "π - my-pi-agent · /jobs",
		// A board that *allocates* its rows: it gives the lanes and the focused job's detail a share
		// of the viewport, so a window one row short of what it needs draws a different board rather
		// than a shorter one — measured at 8 it dropped the detail line, and measured again it read
		// 12. Fourteen is the smallest viewport that draws the whole thing, so it is declared.
		size: { width: 100, rows: 14 },
		render: (width, rows) =>
			new JobListComponent(
				() => JOBS,
				theme,
				{ sessionId: () => "s1", logs: () => ({ lines: [] }), drop: async (job) => `Dropped ${job.id}.` },
				noop,
				noop,
				() => rows,
			).render(width),
	},
	plan: {
		asset: "plan",
		title: "π - my-pi-agent · plan exit",
		// Wide enough for the whole hint row, and tall enough for the 44 rows the frame draws — the
		// window needs one more row than the frame, because a frame that fills its window exactly
		// leaves the scroll row and the hint row on one another in the capture. The body reaches the
		// `## Approach` checklist under the plan's own opening sections; the frame size is fixed so
		// the capture never depends on the resize.
		bounds: { left: 80, top: 80, right: 1080, bottom: 922 },
		size: { width: 120, rows: 44 },
		render: (width, rows) => {
			setThemeInstance(theme);
			return new PlanViewComponent({
				plan: PLAN,
				model: reviewModel({ content: PLAN.content, baseline: PLAN_BASELINE }),
				theme,
				onClose: noop,
				requestRender: noop,
				viewportRows: () => rows,
			}).render(width);
		},
	},
	plans: {
		asset: "plans",
		title: "π - my-pi-agent · /plans",
		// The store board: the lane strip and the rule that names the lane, four rows, the focused
		// row's detail line and the hint row — twelve lines, so the window is sized to the frame rather
		// than leaving spare cells under its closing rule. Pinned, because a sized screen is the only
		// one whose frame `captureScreen` records a fingerprint for — the drift a picture cannot report.
		bounds: { left: 80, top: 80, right: 920, bottom: 360 },
		size: { width: 100, rows: 12 },
		render: (width, rows) => {
			setThemeInstance(theme);
			return new PlanIndexComponent({
				summaries: PLAN_SUMMARIES,
				dir: PLANS_DIR,
				theme,
				// A capture sends no key, so every verb here is the screen's shape rather than a
				// behaviour: the keys the hint row names are the store's, and the frame shows them.
				onSelect: noop,
				onClose: noop,
				reload: async () => PLAN_SUMMARIES,
				requestRender: noop,
				onDelete: async () => ({ removed: 1 }),
				onSweep: async () => ({ report: "Swept this store: nothing to remove." }),
				// The frozen clock every fixture is drawn through, so the ages in the picture are the
				// ages the recorded fingerprint covers.
				now: () => now,
				viewportRows: () => rows,
			}).render(width);
		},
	},
	rewind: {
		asset: "rewind",
		title: "π - my-pi-agent · /rewind",
		// The frame is its header, summary, five prompts, the detail line and the hint:
		// 13 rows, so the window is sized to it rather than leaving a third of the
		// poster empty below the closing rule.
		bounds: { left: 80, top: 80, right: 920, bottom: 350 },
		size: { width: 100, rows: 13 },
		render: (width, rows) =>
			new RewindListComponent({
				points: REWIND_POINTS,
				theme,
				onClose: noop,
				requestRender: noop,
				viewportRows: () => rows,
			}).render(width),
	},
	context: {
		asset: "context",
		title: "π - my-pi-agent · /context",
		bounds: { left: 80, top: 80, right: 920, bottom: 640 },
		size: { width: 100, rows: 30 },
		render: (width, rows) =>
			new ContextComponent({
				theme,
				report: CONTEXT_REPORT,
				read: () => CONTEXT_REPORT,
				isIdle: () => true,
				compact: noop,
				close: noop,
				requestRender: noop,
				viewportRowsSource: () => rows,
			}).render(width),
	},
	watch: {
		asset: "watch",
		title: "π - my-pi-agent · /watchers",
		bounds: { left: 80, top: 80, right: 920, bottom: 330 },
		size: { width: 100, rows: 11 },
		render: (width, rows) =>
			new WatchListComponent(
				() => WATCHES,
				theme,
				{ lines: () => undefined, drop: async (watch) => `Dropped ${watch.id}.` },
				noop,
				noop,
				() => rows,
			).render(width),
	},
	session: {
		asset: "session",
		title: "π - my-pi-agent · /mails",
		// One scope at a time: the strip counts all three, four mail rows fill the body, and the ask under
		// the cursor is the row `Enter` answers. Thirteen rows, so the window is sized to the frame rather
		// than leaving the poster empty below its closing rule.
		bounds: { left: 80, top: 80, right: 1000, bottom: 350 },
		size: { width: 100, rows: 13 },
		render: (width, rows) =>
			new SessionListComponent({
				board: BUS_BOARD,
				theme,
				callbacks: {
					toggleWatch: async () => "Inbox watch off.",
					releaseClaim: async () => true,
					discard: async (ids) => ({ discarded: [...ids], kept: [] }),
					reply: async (message) => `Replied to ${message.fromLabel}.`,
					removeRecord: async (id) => `Removed ${id}'s record.`,
				},
				onClose: noop,
				requestRender: noop,
				now: () => now,
				viewportRowsSource: () => rows,
			}).render(width),
	},
	worktree: {
		asset: "worktree",
		title: "π - my-pi-agent · /worktree",
		bounds: { left: 80, top: 80, right: 920, bottom: 400 },
		size: { width: 100, rows: 16 },
		render: (width, rows) =>
			new WorktreeListComponent({
				snapshot: WORKTREE_SNAPSHOT,
				theme,
				requestRender: noop,
				onDone: noop,
				reload: async () => WORKTREE_SNAPSHOT,
				prune: async () => "Pruned 1 worktree",
				mode: "auto",
				viewportRowsSource: () => rows,
			}).render(width),
	},
	memory: {
		asset: "memory",
		title: "π - my-pi-agent · /memory",
		bounds: { left: 80, top: 80, right: 920, bottom: 330 },
		size: { width: 100, rows: 11 },
		render: (width, rows) =>
			new MemoryPickerComponent(SCREEN_TUI, theme, MEMORY_CALLBACKS, noop, noop, () => rows).render(width),
	},
	wechat: {
		asset: "wechat",
		title: "π - my-pi-agent · /wechat",
		bounds: { left: 80, top: 80, right: 920, bottom: 400 },
		// One conversation: the body is the connection facts, the turn, and its prompt.
		size: { width: 100, rows: 12 },
		render: (width) =>
			new StatusScreenComponent({
				theme,
				view: () => WECHAT_VIEW,
				onClose: noop,
				requestRender: noop,
			}).render(width),
	},
	"hand-off": {
		asset: "hand-off",
		title: "π - my-pi-agent · hand-off",
		size: { width: 100, rows: 35 },
		render: (width, rows) => renderSession(HAND_PART_OF_IT_OFF, width, rows),
	},
	reach: {
		asset: "reach",
		title: "π - my-pi-agent · reach",
		size: { width: 100, rows: 42 },
		render: (width, rows) => renderSession(WHAT_IT_MAY_TOUCH, width, rows),
	},
	card: {
		asset: "card",
		title: "π - my-pi-agent · card",
		size: { width: 100, rows: 30 },
		render: (width, rows) => renderSession(FINISH_ONE_CARD, width, rows),
	},
	chrome: {
		asset: "chrome",
		title: "π - my-pi-agent · chrome",
		// The bounds give 102x36 cells in the capture profile; the pinned size keeps a
		// hint row from wrapping, and the two spare columns keep the footer off the
		// window edge where the crop can shave it. The rows fill the window: a frame
		// shorter than the window leaves its spare cells at the bottom, where nothing
		// in the picture accounts for them, and the spare rows the frame does draw
		// belong above the rails.
		bounds: { left: 80, top: 80, right: 919, bottom: 744 },
		size: { width: 100, rows: 36 },
		render: (width, rows) => renderSession(OPEN_THE_SESSION, width, rows),
	},
};

/** Render the question dialog by capturing the component `ctx.ui.custom` builds. */

function renderQuestion(width: number, rows: number): string[] {
	let component: { render(w: number): string[] } | undefined;
	const tui = { requestRender: noop, terminal: { rows, columns: width } };
	const ctx = {
		ui: {
			custom: (
				factory: (tui: unknown, theme: unknown, keybindings: unknown, done: unknown) => { render(w: number): string[] },
			) =>
				new Promise(() => {
					component = factory(tui, theme, undefined, noop);
				}),
		},
	};
	void askViaTui(ctx as never, QUESTIONS);
	return component ? component.render(width) : [];
}

/** The ANSI frame for one screen, sized to the live terminal or the overrides. */
export function frame(screen: Screen, width: number, rows: number): string {
	// Drawn through the same clock the record and the test use, so the picture is the
	// frame whose fingerprint `captureScreen` writes beside it.
	const lines = frameLines(screen, width, rows);
	// Reset the terminal palette to the theme, clear, then draw the frame and
	// hide the cursor so the capture has no stray glyph.
	const background = `\u001b]11;${pageColors.background}\u0007\u001b]10;${pageColors.text}\u0007`;
	return `\u001b[2J\u001b[H${background}\u001b]0;${screen.title}\u0007${lines.join("\n")}\u001b[J\u001b[?25l`;
}
