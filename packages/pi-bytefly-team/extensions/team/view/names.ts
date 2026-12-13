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
	// One ranked match: the number a transcript prints, the lane, what it says, and whose it is.
	match: "board-match",
	matchRef: "board-match__ref",
	matchLane: "board-match__lane",
	matchTitle: "board-match__title",
	matchOwner: "board-match__owner",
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

	// The bus, as the mails tab draws it — the panes, and the agents' column the roster's sheet keeps.
	team: "board-team",
	teamColumn: "board-team__column",
	teamEmpty: "board-team__empty",
	teamSkeleton: "board-team__skeleton",
	/** The who filter's head: the scope in force, and the list it opens. */
	deskCards: "board-desk__cards",
	deskCardsHead: "board-desk__cards-head",
	/** The filter's own control: the scope in force, with the list it opens under it. */
	deskWhoToggle: "board-desk__who-toggle",
	/** The card list: one row per card a message names, newest first and `no card` last. */
	deskCardList: "board-desk__card-list",
	deskCardRow: "board-desk__card-row",
	/** The row's envelope: the ref, the title, the debt, and the count the mails column keeps. */
	deskCardTop: "board-desk__card-top",
	deskCardRef: "board-desk__card-ref",
	deskCardTitle: "board-desk__card-title",
	deskCardMark: "board-desk__card-mark",
	deskCardCount: "board-desk__card-count",
	/** The row's second line: the card's lane and owner, or what the board holds instead. */
	deskCardFacts: "board-desk__card-facts",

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

	// The desk: the bus's own tab — the cards the mail is about, the mail list, and the message it opened.
	// The three columns are one element's children, so a frame paints a pane and moves nothing.
	desk: "board-desk",
	/** The mails panel itself: the desk's height comes from here, or no pane can scroll. */
	deskPanel: "board-desk__panel",
	/** One option of the session filter: a button pressed while it is the scope in force. */
	deskWhoRow: "board-desk__who-row",
	deskWhoName: "board-desk__who-name",
	/** The asks a session has let sit past the bound, in the warn ink the roster draws them in. */
	deskWhoMark: "board-desk__who-mark",
	/** The rows the list will draw under this row: a number that is a promise about its neighbour. */
	deskWhoCount: "board-desk__who-count",
	/** The filter's own list: one option per session, and the strip it becomes when the desk narrows. */
	deskWhoList: "board-desk__who-list",
	deskList: "board-desk__list",
	deskRead: "board-desk__read",
	/** The list's own box: one row per message, the newest at the top. */
	deskListBody: "board-desk__list-body",
	/** The band's own pane body: a mission group's box, under its caption. */
	paneBody: "board-team__pane-body",
	mail: "board-mail",
	mailBody: "board-mail__body",
	mailFrom: "board-mail__from",
	mailArrow: "board-mail__arrow",
	mailTo: "board-mail__to",
	/** The message clipped under a row's own line: what the reader opens the row to read whole. */
	mailText: "board-mail__text",
	/** The opened message's own head: the kind, the two ends, and the stamp. */
	mailHead: "board-mail__head",
	/** The whole body, at the desk's measure. */
	mailWhole: "board-mail__whole",
	mailFacts: "board-mail__facts",
	/** The one link in that block: the card a message is about, pressed to open its record. */
	mailFactLink: "board-mail__fact-link",
	/** A name inside a row: it is the flex item that may be cut, so the ellipsis lands on a box. */
	mailName: "board-mail__name",
	/** The way back from a message to the list, at the width that shows one track at a time. */
	mailBack: "board-mail__back",
	/** The kind, as a row's first word: the act a reader sorts by before opening one. */
	mailKind: "board-mail__kind",
	/** The card a single-message row is about: the ref, pressed to narrow the desk to it. */
	mailCard: "board-mail__card",
	/** The debt a message states under its head: what the row promised, where it is acted on. */
	mailDebt: "board-mail__debt",
	/** The text's first line, weighted as the message's subject. */
	mailSubject: "board-mail__subject",
	/** The other messages this one is read with, one fence a line. */
	mailChain: "board-mail__chain",
	mailFence: "board-mail__fence",
	mailFenceWho: "board-mail__fence-who",
	mailFenceText: "board-mail__fence-text",
	/** The named files, one to a line and in mono: paths are something a reader types. */
	mailPaths: "board-mail__paths",
	/** The commands the message makes available, in words a reader types. */
	mailDoors: "board-mail__doors",
	/** A card's head over its mail: the caption's box with a ref, a title and a count. */
	mailGroup: "board-mail__group",
	mailGroupRef: "board-mail__group-ref",
	mailGroupTitle: "board-mail__group-title",

	// An age, wherever one is printed: a stamp the ticker keeps honest, pushed to the row's edge.
	stamp: "board-stamp",
	// A state dot, shared by an agent's pill and a waiting row's recipient: one vocabulary for
	// live, quiet, gone and no record, whichever column reads it.
	dot: "board-dot",
	// The owner, as a dot and a name, on both cards inside ACTIVE WORK.
	owner: "board-owner",
} as const satisfies Readonly<Record<string, string>>;
