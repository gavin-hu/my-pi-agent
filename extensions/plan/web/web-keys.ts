/**
 * The review page's keyboard, and the one piece of pointer state a key acts on.
 *
 * The ninth capability out of the review client's template literal — and the last one, by
 * decision: what is left in the bundle after this is wiring (which listener to attach, the
 * frame stream, the boot order), and a rule about which key does what does not belong in a
 * list of `addEventListener` calls.
 *
 * Three rules live here:
 *
 * - **Esc peels one layer.** The shortcut sheet owns its own Esc (the shared dialog runtime
 *   captures it), so this peels the editor first, then the composer, then closes the review,
 *   which is the order a reader pressing it again and again expects.
 * - **A dialog owns the keyboard.** An approval, a confirmation, or a share/name dialog is
 *   modal, so `?` must not open the sheet behind it and no content key may act there; the
 *   sheet keeps `?` for its own close.
 * - **The selection a reader makes is the quote the next comment carries.** The rail button
 *   collapses the selection when it is pressed, so the text is remembered on `mouseup` and
 *   read again at click time; a block with a composer open is not a selection to quote.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import type { KeyHint } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import type { ReviewRole } from "../types.ts";

/** What a key may do: one callback per action the page owns. */
export interface KeyDeps {
	/** Whose page it is, read from the island: the rows whose sentence depends on it say so. */
	role: ReviewRole;
	/** Whether a composer is open, and how to close it. */
	composerOpen(): boolean;
	closeComposer(): void;
	/** Whether a card's comment editor is open, and how to cancel it: Esc's inner layer. */
	editOpen(): boolean;
	closeEdit(): void;
	/** Whether a dialog other than the sheet is open: it owns the keyboard, `?` included. */
	modalOpen(): boolean;
	/** Whether this reader has the single-key shortcuts on. */
	shortcutsOn(): boolean;
	/** Close the review without saving: the owner's. */
	cancel(): void;
	/** The shortcut sheet: whether it is open (it then owns the keyboard) and its toggle. */
	sheetOpen(): boolean;
	toggleSheet(): void;
	/** Walk the blocks by one, in the direction the key names. */
	moveActive(delta: number): void;
	/** Walk the blocks that carry a comment, in the direction the key names. */
	moveComment?(delta: number): void;
	/** Cycle what the page shows: everything, the changes, the comments. */
	cycleView?(): void;
	/** Comment on the block the keyboard is on. */
	commentOnActive(): void;
	/**
	 * Refine the whole plan: a direction that reaches as far as the document.
	 *
	 * The same composer a note uses, opened on the reading line with the refine kind and the plan
	 * reach already chosen — a direction is a note, filed where the reader was, that reaches further.
	 */
	askRefine(): void;
	/** Approve, through its confirmation; and the two writes `s` can stand for. */
	askApprove(): void;
	save(): void;
	/** Whether a control exists for the key to stand for. */
	hasSaveControl(): boolean;
	hasApproveControl(): boolean;
	/** Whether the key landed in a field, where every key is text. */
	typing(target: unknown): boolean;
}

/** The keys a reader can press, as far as this page is concerned. */
export interface KeyEvent {
	key: string;
	metaKey?: boolean;
	ctrlKey?: boolean;
	altKey?: boolean;
	target?: unknown;
	preventDefault(): void;
}

/** What the page offers, for the rows whose sentence or availability depends on it. */
export interface KeySurface {
	/** Whose page it is: the owner writes and closes, a viewer reads. */
	role: ReviewRole;
	/** Whether this review may approve the plan. */
	canApprove: boolean;
	/** Whether the page wired the comment walk (`n`/`N`), so the sheet may name it. */
	hasCommentWalk: boolean;
	/** Whether the page wired the view cycle (`v`). */
	hasViewCycle: boolean;
}

/**
 * One key the page answers and documents.
 *
 * The bindings, the shortcut sheet and the sidebar hint all read this table, because
 * three hand-kept lists of the same keys is how a sheet comes to name a key the page no
 * longer answers. The two layer keys — `Esc` and `?` — carry no `run`: they are handled
 * before the table, because they work while a composer or the sheet owns the keyboard,
 * and they are listed so the sheet documents them with the rest.
 */
export interface WebKey {
	/** Stable id: the sheet's order, and what a test names. */
	id: "approve" | "blocks" | "comments" | "comment" | "refine" | "add" | "view" | "settle" | "close" | "sheet";
	/** The keys as the sheet prints them; the same strings the handler matches. */
	keys: readonly string[];
	/** The sheet's sentence on this page. */
	label(surface: KeySurface): string;
	/** The words the sidebar hint adds after the key, if it names the key at all. */
	hint?(surface: KeySurface): string;
	/** Whether the page offers it; a key nobody can press is not documented. */
	offered?(surface: KeySurface): boolean;
	/** What the key does, for the keys this handler owns; `key` is which binding fired. */
	run?(deps: KeyDeps, key: string): void;
}

/**
 * The page's keys, in the order the sheet lists them.
 *
 * A function rather than a constant because the bundle carries it the way it carries
 * every other rule here: `String()` of a body. A table spliced from data would lose the
 * closures on `label`, `hint`, `offered`, and `run`, and a table the bundle does not
 * carry is a keymap that throws on the first press.
 */
export function webKeys(): readonly WebKey[] {
	return [
		{
			id: "approve",
			keys: ["a"],
			offered: (surface) => surface.canApprove,
			label: () => "Approve and run the plan",
			hint: () => "to approve",
			run: (deps) => deps.askApprove(),
		},
		{
			id: "blocks",
			keys: ["j", "k"],
			label: () => "Next and previous block",
			hint: () => "to move",
			// The block keys share a row: `j` walks forward, `k` back.
			run: (deps, key) => deps.moveActive(key === "k" ? -1 : 1),
		},
		{
			id: "comments",
			keys: ["n", "N"],
			// Offered only when the page wired the walk: a documented key that does nothing is
			// worse than a key the sheet leaves out. No `hint`: the sidebar line names what a
			// reader reaches for first and leaves the rest to the sheet, or it grows forever.
			offered: (surface) => surface.hasCommentWalk,
			label: () => "Next and previous block with a comment",
			run: (deps, key) => deps.moveComment?.(key === "N" ? -1 : 1),
		},
		{
			id: "comment",
			keys: ["c"],
			// A viewer has no composer to open and nothing to write: the row is not offered, and
			// neither the hint nor the sheet names a key the page would ignore.
			offered: (surface) => surface.role !== "viewer",
			label: () => "Comment on the current block",
			hint: () => "to comment",
			run: (deps) => deps.commentOnActive(),
		},
		{
			id: "refine",
			keys: ["r"],
			// The whole plan, rather than the block the composer would open on: the same vocabulary the
			// terminal's `r` speaks, so a direction is one thing on every surface.
			offered: (surface) => surface.role !== "viewer",
			label: () => "Refine the whole plan",
			run: (deps) => deps.askRefine(),
		},
		{
			id: "add",
			keys: ["Enter"],
			offered: (surface) => surface.role !== "viewer",
			label: () => "Add the comment you are writing",
		},
		{
			id: "view",
			keys: ["v"],
			offered: (surface) => surface.hasViewCycle,
			label: () => "Show everything, what changed, or the comments",
			run: (deps) => deps.cycleView?.(),
		},
		{
			id: "settle",
			keys: ["s"],
			offered: (surface) => surface.role !== "viewer",
			label: () => "Save feedback and return to Pi",
			hint: () => "to save",
			run: (deps) => {
				if (deps.hasSaveControl()) deps.save();
			},
		},
		{
			id: "close",
			keys: ["Esc"],
			label: (surface) =>
				surface.role === "owner" ? "Close the composer, the sheet, or the review" : "Close this sheet",
		},
		{
			id: "sheet",
			keys: ["?"],
			label: () => "Toggle this sheet",
			hint: () => "for all shortcuts",
		},
	];
}

/** The rows this page offers, in sheet order. */
export function keyRows(surface: KeySurface): WebKey[] {
	return webKeys().filter((row) => row.offered === undefined || row.offered(surface));
}

/**
 * The surface a handler sees: the role the island named, and the controls and callbacks this
 * page actually wired.
 *
 * The role is passed rather than inferred from which buttons exist: a viewer's page has no
 * save control, and inferring a writer from that absence is exactly how a reader would be
 * told to post a comment the page cannot send. The controls still answer for `hasSaveControl`
 * and `hasApproveControl`, which are about this page's wiring, not about who is looking.
 */
function surfaceOf(deps: KeyDeps): KeySurface {
	return {
		role: deps.role,
		canApprove: deps.hasApproveControl(),
		hasCommentWalk: deps.moveComment !== undefined,
		hasViewCycle: deps.cycleView !== undefined,
	};
}

/**
 * Handle one keydown.
 *
 * A modified key is never a shortcut: `ctrl+s` belongs to the browser. A field owns the
 * keyboard while it has focus, and so does the shortcut sheet while it is open. The
 * content keys come from {@link webKeys}, so the key that acts and the key the sheet
 * documents cannot part company.
 */
export function handleKey(event: KeyEvent, deps: KeyDeps): void {
	if (event.key === "Escape") {
		// The sheet owns its own Esc; this peels the editor, then the composer, then the review.
		if (deps.editOpen()) {
			deps.closeEdit();
			return;
		}
		if (deps.composerOpen()) {
			deps.closeComposer();
			return;
		}
		deps.cancel();
		return;
	}
	if (deps.typing(event.target)) return;
	if (event.metaKey || event.ctrlKey || event.altKey) return;
	// A dialog owns the keyboard, `?` included: the key that closes the sheet must not open
	// it behind an approval.
	if (deps.modalOpen()) return;
	if (event.key === "?") {
		event.preventDefault();
		deps.toggleSheet();
		return;
	}
	// While the shortcut sheet is open it owns the keyboard.
	if (deps.sheetOpen()) return;
	// The reader can turn the single keys off; `?` above still reaches the sheet that turns
	// them back on, and Escape and the buttons keep working.
	if (!deps.shortcutsOn()) return;
	const surface = surfaceOf(deps);
	for (const row of keyRows(surface)) {
		if (row.run === undefined || !row.keys.includes(event.key)) continue;
		event.preventDefault();
		row.run(deps, event.key);
		return;
	}
}

/** What remembering a selection reads, and where it puts it. */
export interface QuoteDeps {
	planEl: ClientNode | null;
	/** A settled review takes no more comments, so it remembers no selection. */
	settled(): boolean;
	/** The text a reader selected inside one block. */
	selectionIn(wrap: ClientNode): string;
	/** Remember it, or forget the last one when the release selected nothing. */
	setPending(quote: { wrap: ClientNode; quote: string } | null): void;
}

/**
 * Remember the text a reader selected, so the rail button can still quote it.
 *
 * A release outside a block, or inside a block whose composer is open, clears what was
 * remembered: the next click must not quote text from somewhere the reader has left.
 */
export function rememberSelection(target: unknown, deps: QuoteDeps): void {
	if (!deps.planEl || deps.settled()) return;
	const node = target as { closest?: (selector: string) => ClientNode | null } | null;
	const wrap = node && typeof node.closest === "function" ? node.closest(".bf-block") : null;
	const quote = wrap && !wrap.querySelector(".bf-composer") ? deps.selectionIn(wrap) : "";
	deps.setPending(wrap && quote ? { wrap, quote } : null);
}

/**
 * The sidebar's one-line keyboard reminder. It names the keys a reader reaches for
 * first and defers to the shortcut sheet (`?`) for the rest, so the line does not
 * have to grow every time a binding is added. It lives beside the table it reads, so the
 * reminder, the sheet and the handler cannot name three different keys.
 */
export function reviewHints(role: ReviewRole, canApprove: boolean): string {
	const surface: KeySurface = { role, canApprove, hasCommentWalk: true, hasViewCycle: true };
	const parts = keyRows(surface)
		.filter((row) => row.hint !== undefined)
		.map(
			(row) => `${row.keys.map((key) => `<kbd class="bf-kbd">${key}</kbd>`).join("/")} ${row.hint?.(surface) ?? ""}`,
		);
	return `<p class="review-hints">Press ${parts.join(", ")}.</p>`;
}

/** The shortcut sheet's rows: the same table the handler dispatches through. */
export function reviewKeys(role: ReviewRole, canApprove: boolean): KeyHint[] {
	const surface: KeySurface = { role, canApprove, hasCommentWalk: true, hasViewCycle: true };
	return keyRows(surface).map((row) => ({ keys: [...row.keys], label: row.label(surface) }));
}

/**
 * The keymap and the quote rule as source, for the client bundle.
 *
 * Every name `handleKey` reads has to travel with it — the table, the rows it offers,
 * and the surface those rows are offered for — or the first press throws instead of
 * matching a row.
 */
export const WEB_KEYS_JS = [handleKey, surfaceOf, keyRows, webKeys, rememberSelection].map(pageSource).join("\n\n");
