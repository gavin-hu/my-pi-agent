/**
 * The board page's document: an inert shell the client fills from the snapshot, with an optional
 * initial snapshot island.
 *
 * The page carries no card text in its markup — not even escaped — so there is no path from a card
 * file to the document's HTML. The optional `#board-data` island is a JSON data block, not markup:
 * every `<` is written as `\u003c` so it cannot close the block, and the client reads it through
 * `textContent` + `JSON.parse` and paints every field as `textContent`. Every field the client shows
 * is set as `textContent` from the JSON frame, which is the one property a page with a
 * model-writable store should have.
 *
 * The shell is complete before the script runs: the toolbar, both panels, the four kit
 * dialogs, the keyboard sheet, and the live region are in the markup, so a slow
 * frame shows a skeleton rather than an empty page. Every id here is a contract with
 * the client (`render.ts`, `team.ts`, `live.ts`, `actions.ts`), and the class
 * contract test holds every class to the kit or to this page's stylesheet.
 */

import {
	appHead,
	baseAttribute,
	docHead,
	liveBadge,
	pageFooter,
	tabTitle,
	widthWarning,
} from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { dialog } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { tabStrip } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";
import type { BoardWire } from "../card/view.ts";
import { boardKeysSheet } from "./keys.ts";
import { BOARD_CLASS as N } from "./names.ts";
import { BOARD_CSS } from "./styles.ts";

/**
 * The two views the window offers: the works, and the mails.
 *
 * The round's tabs were `board` and `team` until #1607, then `cards`, `roster` and `mail` until #1689. The
 * members were a column of names with its own tab, costing a third of the width for six rows, and its facts
 * answered three questions a reader asks elsewhere: who is here is a line in the chrome, what each holds is a
 * lane's foot, and what waits on the seat is the band at the top of the works. Two tabs, one noun each: the
 * round and the bus — and the bus's desk is two columns: the threads, and the thread one of them opened.
 *
 * The words a reader sees (`Works`, `Mails`) are the strip's labels; these values are the wire — the `?view=`
 * a link carries, the document's `data-view`, the pages' stylesheet — so renaming a tab is a change to one
 * table rather than to every address and rule that names it. The three older addresses still resolve:
 * `transport/router.ts` owns the alias table, and the client normalises the same three.
 */
export type PageView = "works" | "mails";

/** Every view, in the order the strip lists them. */
export const PAGE_VIEWS: readonly PageView[] = ["works", "mails"];

/**
 * The document's whole stylesheet: the board's page sheet, which the kit's components already sit
 * under. The ring a card's holder wears inside a turn is the kit's `bf-spin` now, so the page ships
 * one sheet and no unlayered rule in front of it (#1738: the ring used to be composed here, and an
 * unlayered sheet outranks every layer a page's own rules live in).
 */
const PAGE_CSS = BOARD_CSS;

/**
 * Render the document for one initial view.
 *
 * Both panels are rendered and one is `hidden`, so switching tabs costs no request and a
 * shared link opens the tab it names. The document has no form and no write affordance:
 * a page that cannot change a card cannot offer a button the server would refuse.
 */
export function renderBoardPage(
	input: {
		view: PageView;
		base?: string;
		/** The repository this page is a board of, which its header names. */
		repo: string;
		/** The repository root, which is the header name's hover: a name alone cannot tell two clones apart. */
		root: string;
		/** The store these cards are filed under, which its footer names before a frame arrives. */
		where: string;
	},
	snapshot?: BoardWire,
): string {
	const view = input.view;
	// The page answers under the session's mount, so its own script and theme are named
	// from that prefix rather than from the origin's root.
	const base = input.base ?? "";
	return `<!doctype html>
<html lang="en" data-view="${view}"${baseAttribute(base)}>
<head>
${docHead({ title: tabTitle("team"), css: PAGE_CSS, base })}
</head>
<body class="bf-app">
${widthWarning()}
<h1 class="sr-only">team — the works and the mails of this repository</h1>
<a class="skip" href="#main">Skip to the board</a>
${appHead({
	product: "team",
	subject: { id: "board-repo", label: input.repo, title: input.root },
	facts:
		raw(`<button type="button" class="bf-btn ${N.presence}" id="board-presence" aria-haspopup="dialog" aria-expanded="false" title="Who is on this bus, what each holds, and the machines">here</button>
    ${liveBadge({ id: "board-status", label: "connecting…", reloadTitle: "Run /board again if this does not clear" })}`),
	controlsClass: N.bar,
	controls: raw(`<div class="bf-app__group">
    ${tabStrip({
			mode: "panel",
			id: "board-view",
			label: "View",
			selected: view,
			items: [
				{ label: "Works", value: "works" },
				{ label: "Mails", value: "mails" },
			],
		})}
    <p class="bf-gauge ${N.progress}" id="board-progress" role="progressbar" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-label="0 of 0 done" hidden>
      <span class="bf-gauge__cells" id="board-progress-cells" aria-hidden="true"></span>
      <span class="bf-gauge__text" id="board-progress-text">0/0 done</span>
    </p>
  </div>
  <div class="bf-app__group">
    <button type="button" class="bf-field bf-field--button ${N.filter}" id="board-quick-open" aria-haspopup="dialog" aria-expanded="false" title="Filter the cards, or jump to one — / or Ctrl/Cmd+K">
      <span id="board-filter-label">filter cards</span><kbd class="bf-kbd">/</kbd>
    </button>
    <button type="button" class="bf-btn bf-btn--icon ${N.filterClear}" id="board-filter-clear" aria-label="Clear the filter" title="Clear the filter" hidden>×</button>
  </div>`),
})}
<main class="bf-app__main ${N.main}" id="main" tabindex="-1">
  <section class="${N.panel}" id="board-view-panel-works" role="tabpanel" aria-labelledby="board-view-works"${view === "works" ? "" : " hidden"}>
    <div class="${N.band} ${N.team}" id="board-band"></div>
    ${tabStrip({ mode: "filter", id: "board-picker", label: "Lane", items: null, className: N.picker })}
    <div class="${N.lanes}" id="board-lanes"></div>
    <div class="bf-empty ${N.noCards}" id="board-no-cards" hidden>
      <p class="bf-empty__title" id="board-no-cards-title">No cards yet</p>
      <p class="bf-empty__sub" id="board-no-cards-sub">One card per feature: what it delivers, who holds it, and where to start.</p>
      <p class="bf-empty__sub" id="board-no-cards-hint"><code>card add</code> makes one — this page reads, and the tools write.</p>
      <button type="button" class="bf-btn" id="board-no-match-clear" hidden>Clear filter</button>
    </div>
  </section>
  <section class="${N.panel} ${N.deskPanel}" id="board-view-panel-mails" role="tabpanel" aria-labelledby="board-view-mails"${view === "mails" ? "" : " hidden"}>
    <div class="${N.team} ${N.desk}" id="board-desk">
      <section class="${N.deskList}" id="board-desk-list" aria-label="Threads"></section>
      <section class="${N.deskRead}" id="board-desk-read" aria-label="Thread" tabindex="-1"></section>
    </div>
  </section>
</main>
${pageFooter({ factsId: "board-where", facts: `store ${input.where}` })}

${dialog({
	id: "board-card-dialog",
	labelId: "card-dialog-title",
	panelClass: N.dialogPanel,
	body: raw(`<div class="bf-dialog__head ${N.dialogHead}">
      <div class="${N.dialogHeadMain}">
        <span class="${N.dialogId}" id="card-dialog-id"></span>
        <h2 id="card-dialog-title"></h2>
        <span id="card-dialog-kind" hidden></span>
        <span id="card-dialog-owner"></span>
        <span class="${N.rowPriority}" id="card-dialog-priority" hidden></span>
        <span class="${N.dialogState}" id="card-dialog-state"><span id="card-dialog-state-label"></span><span class="${N.dialogAge}" id="card-dialog-since" hidden></span></span>
      </div>
      <button type="button" class="bf-btn bf-btn--icon" id="card-dialog-close" aria-label="Close">×</button>
    </div>
    <div class="bf-dialog__body ${N.dialogBody}">
      <p class="sr-only" id="card-dialog-where" aria-live="polite"></p>
      <p class="${N.dialogReason}" id="card-dialog-reason" hidden></p>
      <section class="${N.dialogSection}" id="card-dialog-contract-section" aria-labelledby="card-dialog-contract-head">
        <h3 class="${N.dialogHeading}" id="card-dialog-contract-head">contract</h3>
        <dl class="${N.dialogFacts} ${N.dialogContract}">
          <dt id="card-dialog-goal-label">goal</dt><dd id="card-dialog-goal" hidden></dd>
          <dt id="card-dialog-acceptance-label">acceptance</dt><dd id="card-dialog-acceptance" hidden></dd>
          <dt id="card-dialog-scope-out-label">scope out</dt><dd id="card-dialog-scope-out" hidden></dd>
          <dt id="card-dialog-verify-label" hidden>verify</dt><dd id="card-dialog-verify" hidden></dd>
          <dt id="card-dialog-authority-label" hidden>authority</dt><dd id="card-dialog-authority" hidden></dd>
          <dt id="card-dialog-deps-label" hidden>deps</dt><dd id="card-dialog-deps" hidden></dd>
          <dt id="card-dialog-tests-label" hidden>tests</dt><dd id="card-dialog-tests" hidden></dd>
          <dt id="card-dialog-contract-paths-label" hidden>paths</dt><dd id="card-dialog-contract-paths" hidden></dd>
        </dl>
        <p class="${N.dialogSign}" id="card-dialog-sign" hidden></p>
      </section>
      <section class="${N.dialogSection}" id="card-dialog-start-section" aria-labelledby="card-dialog-start-head">
        <h3 class="${N.dialogHeading}" id="card-dialog-start-head">to start</h3>
        <dl class="${N.dialogFacts}">
          <dt id="card-dialog-plan-label" hidden>plan</dt><dd class="${N.dialogValue} ${N.dialogPlan}" id="card-dialog-plan" hidden></dd>
          <dt id="card-dialog-paths-label" hidden>paths</dt><dd id="card-dialog-paths" hidden><ul class="${N.dialogPaths}" id="card-dialog-path-list"></ul></dd>
        </dl>
      </section>
      <section class="${N.dialogSection}" id="card-dialog-links-section" aria-labelledby="card-dialog-links-head">
        <h3 class="${N.dialogHeading}" id="card-dialog-links-head">links</h3>
        <dl class="${N.dialogFacts}">
          <dt id="card-dialog-depends-label" hidden>waits on</dt><dd class="${N.dialogValue}" id="card-dialog-depends" hidden></dd>
          <dt id="card-dialog-dependents-label" hidden>waited on by</dt><dd class="${N.dialogValue}" id="card-dialog-dependents" hidden></dd>
        </dl>
      </section>
      <section class="${N.dialogSection}" id="card-dialog-record-section" aria-labelledby="card-dialog-record-head">
        <h3 class="${N.dialogHeading}" id="card-dialog-record-head">record</h3>
        <dl class="${N.dialogFacts}">
          <dt id="card-dialog-updated-label">updated</dt><dd class="${N.dialogValue}" id="card-dialog-updated"></dd>
          <dt id="card-dialog-reviewed-label" hidden>reviewed</dt><dd id="card-dialog-reviewed" hidden></dd>
          <dt id="card-dialog-landed-label" hidden>landed</dt><dd id="card-dialog-landed" hidden></dd>
        </dl>
      </section>
      <section class="${N.dialogSection}" id="card-dialog-notes-section" aria-labelledby="card-dialog-notes-head">
        <h3 class="${N.dialogHeading}" id="card-dialog-notes-head">notes<span class="${N.dialogCount}" id="card-dialog-note-count"></span></h3>
        <ul class="${N.dialogNotes}" id="card-dialog-notes"></ul>
        <p class="bf-dialog__hint" id="card-dialog-no-notes" hidden>no notes yet</p>
        <p class="bf-dialog__hint" id="card-dialog-earlier" hidden></p>
      </section>
    </div>`),
})}

${dialog({
	id: "board-filter-dialog",
	labelId: "board-filter-title",
	panelClass: N.filterPanel,
	body: raw(`<h2 class="sr-only" id="board-filter-title">Filter the cards, or jump to one</h2>
    <input class="bf-input bf-dialog__input" id="board-filter" type="search" role="combobox" aria-expanded="true" aria-controls="board-filter-list" aria-autocomplete="list" aria-describedby="board-filter-status" placeholder="a title, a note, an owner, or #12" autocomplete="off" spellcheck="false" autofocus>
    <ul class="bf-dialog__list" id="board-filter-list" role="listbox" aria-label="Matching cards"></ul>
    <p class="bf-dialog__status" id="board-filter-status" role="status"></p>`),
})}

${dialog({
	id: "board-roster-sheet",
	labelId: "board-roster-title",
	panelClass: N.dialogPanel,
	body: raw(`<div class="bf-dialog__head ${N.dialogHead}">
      <div class="${N.dialogHeadMain}">
        <h2 id="board-roster-title">here</h2>
        <span class="${N.dialogState}" id="board-roster-count"></span>
      </div>
      <button type="button" class="bf-btn bf-btn--icon" id="board-roster-close" aria-label="Close">×</button>
    </div>
    <div class="bf-dialog__body ${N.dialogBody} ${N.team}" id="board-fleet"></div>`),
})}

${boardKeysSheet("In a dialog, /, t and ? wait; Esc closes it, and j and k still walk the cards inside it.")}
${snapshot === undefined ? "" : `<script type="application/json" id="board-data">${JSON.stringify(snapshot).replace(/</g, "\\u003c")}</script>\n`}<script type="module" src="${base}/app.js"></script>
</body>
</html>
`;
}
