/**
 * The board page's class vocabulary, as one table.
 *
 * The document (`page.ts`) and the client bundle cannot import from each other, so a
 * class name used to be a string in each — and two of them were assembled at runtime
 * (`"board-row__priority--" + level`), which is why nothing could compare what the page
 * wears with what `styles.ts` draws. Reading both halves from this table makes those two
 * sets enumerable, and `pages.test.ts` holds them equal.
 *
 * A name here is a **class**, not an id: ids are how the client finds an element
 * (`getElementById`), they are not styled, and `pages.test.ts` pins their list. The
 * shared shapes — a lane, a row, a section, a tone, a badge — are the kit's (`bf-*`);
 * these are the board's own hooks and the details the kit does not name.
 */

/** Every `board-*` class the page wears. Keys are what the code reads; values are what CSS matches. */
export const BOARD_CLASS = {
	// The shell's page hooks and the two panel wrappers.
	bar: "board-bar",
	main: "board-main",
	panel: "board-panel",
	picker: "board-picker",
	progress: "board-progress",
	filter: "board-filter",
	// The × beside the quick open, which is the way back for a mouse while the palette is closed.
	filterClear: "board-filter-clear",
	// The palette's panel: a panel width of its own, so the list is a column of one-line rows.
	filterPanel: "board-filter-dialog__panel",
	noCards: "board-no-cards",
	skeleton: "board-skeleton",
	// The band above the lanes: the head the seat reads first, and the facts line under each row.
	band: "board-band",
	// The chrome's presence button: the count, and the sheet it opens; the names are its hover.
	presence: "board-presence",
	// The keys sheet: three scopes, three heads, and the `or` between two keys of one row.
	keysGroup: "board-keys__group",
	keysOr: "board-keys__or",

	// One lane: a head with a tone rule, then rows.
	lanes: "board-lanes",
	lane: "board-lane",
	laneToggle: "board-lane__toggle",
	// The pens a pulled lane waits on, beside its count: the lane's own fact, so the lane's own name.
	laneSigns: "board-lane__signs",
	laneList: "bf-lane__list",
	laneFoot: "board-lane__foot",
	laneFootCount: "board-lane__foot-count",
	laneWord: "board-lane-word",
	laneSplit: "board-lane__split",
	laneSweep: "board-lane__sweep",

	// One row: the card's body, its facts, and its paths.
	row: "board-row",
	rowBody: "board-row__body",
	// A note leads with what it is — its id, its kind, its order — and whose it is at the far
	// edge, before its name.
	rowTop: "board-row__top",
	rowOwner: "board-row__owner",
	// The ring a holder inside a turn wears is the kit's now (`bf-spin` in components/turn.ts), so this
	// page's table names no class for it: a name here is a rule this sheet draws, and a dead row is
	// what pages.test.ts refuses.
	rowHead: "board-row__head",
	rowNotes: "board-row__notes",
	rowPaths: "board-row__paths",
	// The `+N` marker trails the row rather than being a tag that can be left alone on a line.
	rowMore: "board-row__more",
	// A priority is a word and a level, not a second tag: the level is what it is coloured by.
	rowPriority: "board-row__priority",
	rowPriorityHigh: "board-row__priority--high",
	rowPriorityLow: "board-row__priority--low",

	// The card dialog: the record of one card — its reason, a ladder of facts, the contract
	// it promises, and its notes.
	dialogPanel: "board-dialog__panel",
	dialogHead: "board-dialog__head",
	dialogHeadMain: "board-dialog__head-main",
	dialogId: "board-dialog__id",
	dialogState: "board-dialog__state",
	// How long the card has held the lane the head names, in the lane word's own line.
	dialogAge: "board-dialog__age",
	dialogBody: "board-dialog__body",
	dialogSection: "board-dialog__section",
	dialogHeading: "board-dialog__heading",
	dialogCount: "board-dialog__count",
	dialogFacts: "board-dialog__facts",
	dialogPaths: "board-dialog__paths",
	dialogPath: "board-dialog__path",
	dialogValue: "board-dialog__value",
	dialogPlan: "board-dialog__plan",
	// The sentence the card face prints, whole, and the promise it was opened to read: the
	// contract's block is its own, and its signature closes it.
	dialogReason: "board-dialog__reason",
	dialogContract: "board-dialog__contract",
	dialogSign: "board-dialog__sign",
	dialogNotes: "board-dialog__notes",
	dialogNote: "board-dialog__note",
	dialogNoteFoot: "board-dialog__note-foot",
	dialogNoteBy: "board-dialog__note-by",
	dialogNoteAt: "board-dialog__note-at",
	dialogNoteText: "board-dialog__note-text",

	// The bus, as the mails tab draws it — two columns: the threads, and the thread one of them opened.
	team: "board-team",
	teamColumn: "board-team__column",
	teamEmpty: "board-team__empty",
	teamSkeleton: "board-team__skeleton",
	/** The thread list: one row a card, newest first, under the two section caps. */
	deskThreads: "board-desk__threads",
	/** One thread, drawn as the board draws the card that names it. */
	thread: "board-desk__thread",
	threadTop: "board-desk__thread-top",
	threadTitle: "board-desk__thread-title",
	threadReason: "board-desk__thread-reason",
	threadOwed: "board-desk__thread-owed",
	threadMeta: "board-desk__thread-meta",
	threadMail: "board-desk__thread-mail",
	threadRecord: "board-desk__thread-record",

	// Left: one row per session, the lead pinned first.
	agents: "board-team__agents",
	// The machines, as one line after the last session: a machine is where a session is, not a member.
	elsewhere: "board-team__elsewhere",
	// The seat with nobody in it: an office, not a session, so it takes the card's inside and not its
	// name — the column counts sessions, and this row is the one thing a reader looks for instead.
	seat: "board-seat",
	agent: "board-agent",
	agentBody: "board-agent__body",
	agentHead: "board-agent__head",
	monogram: "board-agent__monogram",
	agentName: "board-agent__name",
	agentChips: "board-agent__chips",
	agentState: "board-agent__state",
	agentMail: "board-agent__mail",
	missions: "board-team__missions",
	mission: "board-team__mission",
	missionRef: "board-team__mission-ref",
	missionLane: "board-team__mission-lane",
	missionAge: "board-team__mission-age",
	// A parked card's own line: the one reason the roster is owed without opening the card.
	missionWhy: "board-team__mission-why",
	agentNone: "board-team__none",
	// Both "there is more" controls and the folded history row: one shape for one fact.
	fold: "board-fold",

	// Middle: the seat's own asks, over the four lanes that hold open cards.
	queue: "board-queue",
	queueRow: "board-queue__row",
	queueRef: "board-queue__ref",
	// The two blocks a row is: the title's line, and the facts' — the pill, the kind, the sentence,
	// the owner and the age, under the title they belong to.
	queueHead: "board-queue__head",
	queueFacts: "board-queue__facts",
	// The pill and the kind as one track: the row's scan key, and the column the reason starts after.
	queueLabels: "board-queue__labels",
	queueWhy: "board-queue__why",
	// The label over the swimlanes, which count open cards rather than asks.
	queueBoard: "board-team__board",
	teamLanes: "board-team__lanes",
	// A person's lines: the cards one session holds, one line each.

	// The desk: two hosts in one element, so a frame paints a host and moves nothing else.
	desk: "board-desk",
	/** The mails panel itself: the desk's height comes from here, or no pane can scroll. */
	deskPanel: "board-desk__panel",
	deskList: "board-desk__list",
	deskRead: "board-desk__read",
	/** The pane's head: the column's name, the card's ref, and the count. */
	deskHead: "board-desk__head",
	deskHeadRef: "board-desk__head-ref",
	/** One message, one row: byline, debt, text, and its own register under the text. */
	said: "board-desk__said",
	saidWho: "board-desk__who",
	saidFacts: "board-desk__facts",
	saidPaths: "board-desk__paths",
	saidDoors: "board-desk__doors",
	/** The band's own pane body: a mission group's box, under its caption. */
	paneBody: "board-team__pane-body",
	/** A message's two ends: a name, its dot, and the arrow between them. */
	mailFrom: "board-mail__from",
	mailArrow: "board-mail__arrow",
	mailTo: "board-mail__to",
	/** The whole body, as the message said it. */
	mailWhole: "board-mail__whole",
	/** A name inside a row: it is the flex item that may be cut, so the ellipsis lands on a box. */
	mailName: "board-mail__name",
	/** The kind, as a row's first word: the act a reader sorts by before opening one. */
	mailKind: "board-mail__kind",
	/** The debt a message states under its byline: what it owes, and the one line it is acted on. */
	mailDebt: "board-mail__debt",
	/** The text's first line, weighted as the message's subject. */
	mailSubject: "board-mail__subject",

	// An age, wherever one is printed: a stamp the ticker keeps honest, pushed to the row's edge.
	stamp: "board-stamp",
	// A state dot, shared by an agent's pill and a waiting row's recipient: one vocabulary for
	// live, quiet, gone and no record, whichever column reads it.
	dot: "board-dot",
	// The owner, as a dot and a name, on both cards inside ACTIVE WORK.
	owner: "board-owner",
} as const satisfies Readonly<Record<string, string>>;

/** A page's vocabulary: a key per thing it dresses, and the class it wears. */
export type ClassNames = Readonly<Record<string, string>>;

/** What a class name may be: lowercase, hyphenated, and nothing a script could misread. */
export const KEBAB = /^[a-z][a-z0-9_-]*$/;

/** What the global the table is bound to may be: a JavaScript identifier, and nothing else. */
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** The declared global the table is bound to in a page's bundle. */
const NAMES_GLOBAL = "N";

/**
 * The table as one script statement, for a client bundle to start with.
 *
 * `JSON.stringify` is the serializer because the values are already strings that pass
 * {@link KEBAB}; the check before it is what makes that true, and its message names the
 * offending key and value so the fix is obvious.
 */
export function namesScript(table: ClassNames, global: string = NAMES_GLOBAL): string {
	for (const [key, value] of Object.entries(table)) {
		if (!KEBAB.test(value)) throw new Error(`the class name for "${key}" is not a kebab-case name: "${value}"`);
	}
	if (!IDENTIFIER.test(global)) throw new Error(`"${global}" is not a name a script can declare`);
	return `var ${global} = ${JSON.stringify(table)};`;
}
