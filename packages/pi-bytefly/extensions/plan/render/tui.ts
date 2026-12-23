/**
 * Terminal rendering for the plan review screen.
 *
 * `PlanViewComponent` is the scrollable review screen the `present` action opens
 * for approval. The plan body is rendered by Pi's own `Markdown` component with
 * the active Markdown theme, so headings, lists, code, links, and quotes match
 * the rest of the application; plan-authored control characters are stripped
 * first so the file cannot drive the terminal. Task checkboxes are recolored
 * and the footer colors the primary actions. Approving leaves plan mode, seeds the
 * plan's steps into the todo list, and finalizes the session goal, so it asks `y/N`
 * first through the shared `ConfirmState`, naming those three effects in the footer;
 * the plan stays mounted, and `Esc` backs out of the question before it backs
 * out of the review. `Ctrl+C` is the one key that ends the turn instead: it
 * closes the screen with `interrupt`, whatever layer has the keyboard, so an
 * interrupt is never answered as if the reader had dismissed something. `mode: "view"` is the store's
 * read: the same drawing, with `a`, `r` and `x` gone rather than inert — a key that is drawn and signs
 * nothing is worse than a missing one — and `Esc` back to the list or `w` the page as its ways out; the
 * review itself has no `w`, because its surface was chosen before the screen opened (#1724). It
 * returns the chosen action through `onClose` so the caller can act only after
 * the screen is gone and input focus is free again.
 */

import { basename } from "node:path";
import { getMarkdownTheme, type Theme } from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Editor,
	Key,
	type MarkdownTheme,
	matchesKey,
	type TUI,
	type TuiMouseEvent,
	type TuiMouseEventResult,
	truncateToWidth,
} from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ConfirmState } from "@gavin-hu/pi-bytefly/lib/surface/tui/confirm.ts";
import { isCloseKey, isInterruptKey } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import {
	type ScreenHint,
	screenHint,
	type ViewportRowsSource,
	viewportRows,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { checkbox, emptyState } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { plainRule, titleRule } from "@gavin-hu/pi-bytefly/lib/surface/tui/rules.ts";
import { editorTheme, paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { taskMarker } from "../doc/digest.ts";
import { actionHints, endingHints, type PlanViewMode, SCROLL_HINTS, SECTION_HINTS } from "./hints.ts";
import { sectionIdOf } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { planTitle, type StoredPlan } from "../plans.ts";
import type { ReviewModel } from "../review/model.ts";
import type { ApprovalEffects } from "../types.ts";
import { approvalFacts } from "../review/approval.ts";
import { NoteComposer, type NoteComposerResult, type NoteDraft } from "./note-composer.ts";
import { notesBlock, notesHeld, seededDrafts } from "./notes.ts";
import { promiseLines } from "./promise.ts";
import { markdownLines, rowRuleFor, sectionLines } from "./rows.ts";
import { scrollRow, type SectionOffset } from "./scroll-row.ts";

/** What the user chose from the read/review screen. */
export type PlanViewAction = "approve" | "refine" | "send" | "keep" | "browser" | "exit" | "interrupt";

/** Rendered body lines for a width, plus the section offsets into them. */
interface BodyCache {
	width: number;
	lines: string[];
	sections: SectionOffset[];
	/** Sections that differ from what the previous review showed. */
	changedCount: number;
}

export interface PlanViewOptions {
	plan: StoredPlan;
	/** Everything the screen draws, from one reading of the plan and the baseline. */
	model: ReviewModel;
	theme: Theme;
	/**
	 * Called once when the screen closes. `refinement` carries the typed text
	 * when the action is `refine` and the inline editor was used.
	 */
	onClose: (action: PlanViewAction, refinement?: string, place?: string) => void;
	requestRender: () => void;
	viewportRows?: ViewportRowsSource;
	/** TUI handle for the inline refine editor; without it, `r` closes with `refine`. */
	tui?: TUI;
	/** Markdown theme for the body; defaults to Pi's active theme. */
	markdownTheme?: MarkdownTheme;
	/**
	 * What the screen is for: the review that can sign (`a`, `r`, `c`, `x`), or the read `/plans` opens,
	 * which keeps `Esc` and `w` and has no key that signs. Defaults to `"review"`.
	 */
	mode?: PlanViewMode;
	/**
	 * The drafts the screen holds, reported whenever they change.
	 *
	 * The screen owns them while it is open — one note per place, so a second `c` edits rather than
	 * twins — and hands the whole list up rather than a delta, so a delete needs no second channel and
	 * the caller never has to reconcile two lists.
	 */
	onNotes?: (drafts: readonly NoteDraft[]) => void;
}

/** Rows the screen shows when the terminal height is unknown. */
const DEFAULT_ROWS = 20;
/** Header, blanks, footer, and closing rule around a non-empty plan. */
const CHROME_ROWS = 5;
/** Narrowest width where Markdown's 2-column padding still fits the body. */
const MIN_PADDED_WIDTH = 6;
/** Left/right body padding, matching the rest of the screen chrome. */
const BODY_PADDING = 2;

/**
 * Wrap the Markdown theme so task checkboxes read at a glance with the shared
 * `◼`/`◻` vocabulary, the same box the bytefly screen and the question dialog
 * draw. The marker's own split, and the padding that keeps a wrapped task line
 * under its own indent, belong to `taskMarker`: the transcript draws the same item
 * without a Markdown theme.
 */
function planMarkdownTheme(theme: Theme, base: MarkdownTheme): MarkdownTheme {
	return {
		...base,
		listBullet: (text) => {
			const marker = taskMarker(text);
			if (marker === null) return base.listBullet(text);
			return `${base.listBullet(marker.pre)}${checkbox(theme, marker.checked)}${marker.post}`;
		},
	};
}

/**
 * Put the changed-section mark in the body's left margin.
 *
 * `build` renders a section alone, so its first line is the heading a reader is
 * looking for; a suffix would compete with that heading for columns, while a margin
 * mark costs none and sits where a diff's gutter does. The first padding column
 * gives way to it, so the heading does not move; a body drawn at the very margin (a
 * terminal under six columns) takes the mark in front and loses its tail instead.
 */
function markChanged(theme: Theme, rendered: string[], width: number): void {
	const [first] = rendered;
	if (first === undefined) return;
	const mark = paint(theme, "accent", GLYPHS.changed);
	rendered[0] = first.startsWith(" ") ? `${mark}${first.slice(1)}` : truncateToWidth(`${mark} ${first}`, width);
}

/** What a review handed no approval facts may promise: plan mode off, nothing else. */
const UNKNOWN_APPROVAL: ApprovalEffects = { steps: 0, judged: 0, setsGoal: false };

/**
 * The approval question, with what `y` does written after its answer.
 *
 * The question and its `y/N` lead, so a narrow footer cuts the consequences rather than the answer,
 * the way the hints are dropped whole. The consequences themselves are `approvalFacts`' — the same
 * words the page's dialog draws — because the two surfaces ask one question.
 */
function approvalQuestion(approval: ApprovalEffects = UNKNOWN_APPROVAL, notes = 0): string {
	return `Approve & run the plan? y/N \u2014 ${approvalFacts(approval, notes)}`;
}

/**
 * What a screen holding an unsent note says to the two keys that would leave it behind.
 *
 * A draft is the reader's, not the plan's: nothing sends it but them, so the ways out name the two keys
 * that settle it rather than closing over words they wrote and have not sent.
 */
const DRAFT_REFUSAL = "There is a draft note — s sends it, c edits it";

const NO_PLACE_REFUSAL = "This plan names no section — a note needs one to sit under";

/** Scrollable plan review screen opened by the `present` action. */
export class PlanViewComponent implements Component {
	private offset = 0;
	private visible = DEFAULT_ROWS;
	private maxOffset = 0;
	/** Rendered body lines and section offsets, cached per width. */
	private cache: BodyCache | null = null;
	/** True while the inline refine editor owns the keyboard. */
	private editing = false;
	/** The y/N approval question, shared with the other destructive screens. */
	private readonly confirm = new ConfirmState();
	/** The inline refine editor, built lazily once a TUI handle is available. */
	private editor: Editor | null = null;
	/** The note composer, while it holds the keyboard. */
	private composer: NoteComposer | null = null;
	/** The drafts this screen holds, one per place: the notes a send will carry. */
	private readonly drafts: Map<string, NoteDraft>;
	/** The sentence a refused key left behind, drawn where the hints are until another key acts. */
	private refused: string | null = null;

	constructor(private readonly options: PlanViewOptions) {
		// A draft an earlier round wrote is in the ledger, and this map projects it: seeded here, so `s`
		// sends it and `c` edits it rather than opening blank over words that already exist.
		this.drafts = seededDrafts(options.model.notes);
	}

	private get theme(): Theme {
		return this.options.theme;
	}

	/** What this screen is for: a review that can sign, or the read `/plans` opens. */
	private get mode(): PlanViewMode {
		return this.options.mode ?? "review";
	}

	/** True for a read, which draws no key that signs and signs nothing if one is pressed. */
	private get viewing(): boolean {
		return this.mode === "view";
	}

	/**
	 * Styled, width-safe body lines for the given outer width, plus where each
	 * heading section starts. Sections are rendered independently because Pi's
	 * `Markdown` exposes no source-line map: rendering a section alone is the only
	 * reliable way to know its first body line.
	 */
	private build(width: number): BodyCache {
		if (this.cache?.width === width) return this.cache;
		const padding = width >= MIN_PADDED_WIDTH ? BODY_PADDING : 0;
		const base = this.options.markdownTheme ?? getMarkdownTheme();
		const theme = planMarkdownTheme(this.theme, base);
		const model = this.options.model;
		const chunks = model.sections;
		const lines: string[] = [];
		// What a reader meets first, before the work; the section offsets start below it.
		if (model.bands.length > 0) lines.push(...promiseLines(this.theme, model.bands, width));
		const sections: SectionOffset[] = [];
		chunks.forEach((chunk, index) => {
			const moved = chunk.changed;
			// Two sections are a matrix of the lines they already hold; every other section is the
			// markdown it was, so a drawing never costs a section its words.
			const rows = rowRuleFor(chunk.title);
			const rendered =
				rows === undefined
					? markdownLines(chunk.text, width, padding, theme)
					: sectionLines(this.theme, theme, chunk.text, width, padding, rows);
			sections.push({
				title: chunk.title,
				offset: lines.length,
				...(moved ? { changed: true } : {}),
			});
			if (moved) markChanged(this.theme, rendered, width);
			lines.push(...rendered);
			// Sections render independently, so restore the blank line a heading-only
			// chunk omits before the next section.
			if (index < chunks.length - 1 && lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
		});
		// One block for every note, after the plan's own words: a note whose section this plan lost is a
		// `§ —` row here rather than a drawer of its own, and the plan itself reads uninterrupted.
		lines.push(
			...notesBlock(
				this.theme,
				[...this.drafts.values()],
				model.notes.map((placed) => placed.note),
				width,
			),
		);
		this.cache = { width, lines, sections, changedCount: chunks.filter((chunk) => chunk.changed).length };
		return this.cache;
	}

	/** The section the viewport is in; above every heading — the head rows — the one it opens on. */
	private currentSection(sections: SectionOffset[]): SectionOffset | undefined {
		let current: SectionOffset | undefined;
		for (const section of sections) {
			if (section.offset > this.offset) break;
			current = section;
		}
		return current ?? sections[0];
	}

	/** Scroll to the next (`1`) or previous (`-1`) section heading. */
	private jumpSection(direction: 1 | -1): void {
		const sections = this.cache?.sections ?? [];
		if (sections.length < 2) return;
		if (direction === 1) {
			const next = sections.find((section) => section.offset > this.offset);
			this.scrollTo(next ? next.offset : this.maxOffset);
			return;
		}
		let previous: SectionOffset | undefined;
		for (const section of sections) {
			if (section.offset >= this.offset) break;
			previous = section;
		}
		this.scrollTo(previous ? previous.offset : 0);
	}

	/** Move the view to an absolute body line, clamped to the plan. */
	private scrollTo(offset: number): void {
		const next = Math.min(Math.max(0, offset), this.maxOffset);
		if (next === this.offset) return;
		this.offset = next;
		this.options.requestRender();
	}

	private scroll(delta: number): void {
		this.scrollTo(this.offset + delta);
	}

	/** Rows a half-page key moves; at least one. */
	private halfPage(): number {
		return Math.max(1, Math.floor(this.visible / 2));
	}

	/** Lazily build the inline refine editor; needs a TUI handle. */
	private ensureEditor(): Editor | null {
		if (!this.options.tui) return null;
		if (!this.editor) {
			const editor = new Editor(this.options.tui, editorTheme(this.theme));
			editor.onSubmit = (value) => this.submitRefinement(value);
			this.editor = editor;
		}
		return this.editor;
	}

	/** Open the inline refine input; without a TUI, close with `refine` as before. */
	private startRefine(): void {
		const editor = this.ensureEditor();
		if (!editor) {
			this.options.onClose("refine");
			return;
		}
		editor.setText("");
		editor.focused = true;
		this.editing = true;
		this.options.requestRender();
	}

	/** Leave the inline refine input without submitting; the review stays open. */
	private cancelRefine(): void {
		this.editing = false;
		if (this.editor) this.editor.focused = false;
		this.options.requestRender();
	}

	/** The sections a note may be filed under, by the ids the ledger keys them: the plan's own. */
	private places(): Array<{ id: string; title: string }> {
		const seen = new Set<string>();
		const places: Array<{ id: string; title: string }> = [];
		for (const section of this.options.model.sections) {
			const id = sectionIdOf(section.title);
			if (id === undefined || seen.has(id)) continue;
			seen.add(id);
			places.push({ id, title: section.title });
		}
		return places;
	}

	/**
	 * Open the composer at the section the viewport is in, editing the draft already filed there.
	 *
	 * The cursor is the place: the scroll row already names the section the reader is looking at, so the
	 * common note costs no choice at all, and the header's `place` field is only the override — which is
	 * what makes a plan that fits one screen commentable anywhere in it.
	 */
	private startNote(): void {
		const places = this.places();
		const first = places[0];
		if (first === undefined) return void this.refuse(NO_PLACE_REFUSAL);
		const at = this.currentSection(this.cache?.sections ?? [])?.title ?? first.title;
		const place = sectionIdOf(at) ?? first.id;
		const held = this.drafts.get(place);
		this.composer = new NoteComposer({
			theme: this.theme,
			places,
			place,
			...(held === undefined ? {} : { kind: held.kind, text: held.body }),
			...(this.options.tui === undefined ? {} : { tui: this.options.tui }),
			requestRender: () => this.options.requestRender(),
			onClose: (result) => this.closeNote(result),
		});
		this.options.requestRender();
	}

	/** Take the composer's answer: file the note, keep the words, or end the turn. */
	private closeNote(result: NoteComposerResult): void {
		this.composer = null;
		if (result.action === "interrupt") {
			this.options.onClose("interrupt");
			return;
		}
		const { place, kind, body } = result.note;
		// An empty body is a note with no words, which is a delete — the only way to take a draft back
		// without a key of its own.
		if (body === "") this.drafts.delete(place);
		else this.drafts.set(place, { place, kind, body });
		// The NOTES block is part of the body, so a draft changes the rows the last build made.
		this.cache = null;
		this.options.onNotes?.([...this.drafts.values()]);
		this.options.requestRender();
	}

	/** Submit the typed refinement; an empty buffer stays in the editor. */
	private submitRefinement(value: string): void {
		const text = value.trim();
		if (!text) return;
		this.editing = false;
		if (this.editor) this.editor.focused = false;
		// A direction is filed where it was written: the section the reader was reading when they typed
		// it is the one it is about, and the round reports it as a `[refine · plan]` line.
		this.options.onClose("refine", text, this.currentPlace());
	}

	/** The section the viewport is in, as the ledger keys one; undefined when the plan names none. */
	private currentPlace(): string | undefined {
		const title = this.currentSection(this.cache?.sections ?? [])?.title ?? "";
		return sectionIdOf(title);
	}

	/** Say one sentence in the hint row, for a key that will not act: the reader sees why not. */
	private refuse(said: string): true {
		this.refused = said;
		this.options.requestRender();
		return true;
	}

	/** Refuse a key that would leave a draft behind, saying which two keys settle it instead. */
	private holdingDraft(): boolean {
		return this.drafts.size > 0 && this.refuse(DRAFT_REFUSAL);
	}

	/** What the scroll row says about the notes: the count, and how many of them are still drafts. */
	private noteLabel(): string {
		const total = notesHeld(this.options.model.notes, this.drafts.size);
		if (total === 0) return "";
		const notes = `${total} note${total === 1 ? "" : "s"}`;
		const drafts = this.drafts.size === 0 ? "" : ` · ${this.drafts.size} draft${this.drafts.size === 1 ? "" : "s"}`;
		return `${notes}${drafts}`;
	}

	handleInput(data: string): void {
		// A refusal is about the key just pressed, so every key clears the last one before it acts.
		this.refused = null;
		// The composer owns the keyboard while it is open: its Tab, its arrows and its Enter are its own,
		// and its Ctrl+C is the review's interrupt, which it hands back itself.
		if (this.composer) {
			this.composer.handleInput(data);
			return;
		}
		// Ctrl+C interrupts the turn, so it answers whatever layer holds the keyboard:
		// the reader asked for the review to stop, not for the plan to be kept.
		if (isInterruptKey(data)) {
			// A review's interrupt ends the turn it was asked on; a read has no turn to end, so it leaves.
			this.options.onClose(this.viewing ? "keep" : "interrupt");
			return;
		}
		if (this.editing) {
			if (isCloseKey(data)) {
				this.cancelRefine();
				return;
			}
			this.editor?.handleInput(data);
			this.options.requestRender();
			return;
		}
		// A pending question owns the keyboard, so a scroll key cannot slip past it
		// and `Esc` backs out of the question rather than the review.
		if (this.confirm.pending) {
			if (this.confirm.resolve(data) !== undefined) this.options.requestRender();
			return;
		}
		if (isCloseKey(data)) {
			// A draft is the reader's to send: Esc settles it first, then leaves the review.
			if (this.holdingDraft()) return;
			this.options.onClose("keep");
			return;
		}
		// Page keys keep one line of context instead of replacing the whole screen.
		const page = Math.max(1, this.visible - 1);
		if (matchesKey(data, Key.up) || data === "k") this.scroll(-1);
		else if (matchesKey(data, Key.down) || data === "j") this.scroll(1);
		else if (matchesKey(data, Key.pageUp) || data === "b") this.scroll(-page);
		else if (matchesKey(data, Key.pageDown) || data === " ") this.scroll(page);
		else if (matchesKey(data, Key.ctrl("u")) || data === "u") this.scroll(-this.halfPage());
		else if (matchesKey(data, Key.ctrl("d")) || data === "d") this.scroll(this.halfPage());
		else if (matchesKey(data, Key.home) || data === "g") this.scrollTo(0);
		else if (matchesKey(data, Key.end) || data === "G") this.scrollTo(this.maxOffset);
		else if (data === "n") this.jumpSection(1);
		else if (data === "p") this.jumpSection(-1);
		else if (!this.viewing && data === "a") {
			this.confirm.ask(
				approvalQuestion(this.options.model.approval, notesHeld(this.options.model.notes, this.drafts.size)),
				() => this.options.onClose("approve"),
			);
			this.options.requestRender();
		} else if (!this.viewing && data === "r") this.startRefine();
		else if (!this.viewing && data === "c") this.startNote();
		else if (!this.viewing && data === "s" && this.drafts.size > 0) this.options.onClose("send");
		else if (this.viewing && data === "w") {
			// `w` is the read's alone: a review's surface was chosen before this screen opened, so a key
			// here would be a second answer to a question already answered (#1724).
			this.options.onClose("browser");
		} else if (!this.viewing && data === "x") {
			// Leaving plan mode throws the review away, and a draft with it.
			if (this.holdingDraft()) return;
			this.options.onClose("exit");
		}
	}

	/** Wheel scrolling in fullscreen; regular mode leaves the wheel to the terminal. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (event.type !== "wheel" || !event.wheelDelta) return undefined;
		this.scroll(event.wheelDelta);
		return { handled: true };
	}

	invalidate(): void {
		this.cache = null;
		this.editor?.invalidate();
		this.composer?.invalidate();
	}

	render(width: number): string[] {
		const theme = this.theme;
		const w = Math.max(1, width);
		const plan = this.options.plan;
		const title = sanitizeLine(planTitle(basename(plan.path)));

		const previousWidth = this.cache?.width;
		const built = !this.options.model.empty ? this.build(w) : { width: w, lines: [], sections: [], changedCount: 0 };
		const body = built.lines;
		const sections = built.sections;
		const changedCount = built.changedCount;
		const editorLines = this.editing ? (this.editor?.render(Math.max(1, w - 2)) ?? []) : [];
		const editorRows = editorLines.length > 0 ? editorLines.length + 2 : 0;
		const composerLines = this.composer ? this.composer.render(w) : [];
		const composerRows = composerLines.length === 0 ? 0 : composerLines.length + 1;
		const changedRows = changedCount > 0 ? 1 : 0;
		const chrome = CHROME_ROWS + changedRows + (body.length === 0 ? 1 : 0) + editorRows + composerRows;
		const visible = viewportRows(this.options.viewportRows, { chrome, fallback: DEFAULT_ROWS });
		this.visible = visible;
		const maxOffset = Math.max(0, body.length - visible);
		// Markdown has no source-line map, so a resize keeps the offset's fraction
		// of the plan: the reader stays at roughly the same place.
		if (previousWidth !== undefined && previousWidth !== w && this.maxOffset > 0 && maxOffset > 0) {
			this.offset = Math.round((this.offset / this.maxOffset) * maxOffset);
		}
		this.maxOffset = maxOffset;
		this.offset = Math.min(Math.max(0, this.offset), maxOffset);
		const sectionLabel = this.currentSection(sections);

		// A read is the same screen without the word a review earns, and nothing on it signs.
		const rule = this.viewing ? `Plan · ${title}` : `Plan Review · ${title}`;
		const lines: string[] = [titleRule(theme, w, truncateToWidth(rule, Math.max(1, w - 6)))];
		lines.push("");
		if (changedCount > 0) {
			const noun = changedCount === 1 ? "section" : "sections";
			lines.push(
				truncateToWidth(`  ${paint(theme, "accent", `${changedCount} ${noun} changed since your last review`)}`, w),
			);
		}

		const end = Math.min(body.length, this.offset + visible);
		for (let i = this.offset; i < end; i++) lines.push(body[i]);
		if (body.length === 0) lines.push(...emptyState(theme, w, { label: "This plan is empty." }));

		if (this.editing) {
			// Keep the scroll position visible while editing: the body above is still
			// clipped, so the reader needs to know where they are.
			if (this.maxOffset > 0)
				lines.push(scrollRow(theme, w, this.offset, end, body.length, sectionLabel, this.noteLabel()));
			else lines.push("");
			lines.push(truncateToWidth(`  ${paint(theme, "meta", "Refine the plan:")}`, w));
			for (const line of editorLines) lines.push(truncateToWidth(`  ${line}`, w));
			lines.push("");
			lines.push(screenHint(theme, w, ["Esc back to plan", { text: "Enter submit", color: "ok" }]));
		} else if (this.composer) {
			// The body above is still clipped, so the reader keeps their place while the note is written.
			if (this.maxOffset > 0)
				lines.push(scrollRow(theme, w, this.offset, end, body.length, sectionLabel, this.noteLabel()));
			else lines.push("");
			lines.push(...composerLines);
		} else {
			if (this.maxOffset > 0)
				lines.push(scrollRow(theme, w, this.offset, end, body.length, sectionLabel, this.noteLabel()));
			else lines.push("");
			const pending = this.confirm.pending;
			// Rated, not appended: the jump sits above the actions and the scroll keys,
			// because a key that opens nothing else has no way to be found.
			const jump: ScreenHint[] = sections.length > 1 ? SECTION_HINTS : [];
			const ending = endingHints(this.mode, this.drafts.size);
			const action = actionHints(this.mode);
			const hints: ScreenHint[] =
				this.maxOffset > 0 ? [...ending, ...jump, ...action, ...SCROLL_HINTS] : [...ending, ...action];
			lines.push(
				pending
					? truncateToWidth(`  ${paint(theme, "warn", pending.prompt)}`, w)
					: this.refused === null
						? screenHint(theme, w, hints)
						: truncateToWidth(`  ${paint(theme, "warn", this.refused)}`, w),
			);
		}
		lines.push(plainRule(theme, w));
		return lines;
	}
}
