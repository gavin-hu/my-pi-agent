/**
 * The review's deliberate endings, as markup and as behaviour: the three dialogs the page draws —
 * the approval confirmation, the one Save and Back to Pi share, and the refine that asks for words.
 *
 * `WEB_CONFIRM_JS` is a fragment of the same IIFE `web-client.ts` ships. The dialogs' markup and the
 * shared runtime are the page's; what an action asks, and what it runs once answered, are here, so a
 * dialog's sentence and its button can be read in one place. `dirty` is the only fact that gates a
 * prompt: with nothing the file does not have, the action runs as it always did.
 */

import type { ApprovalEffects } from "../types.ts";
import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { dialog } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { approvalFacts } from "../review/approval.ts";

/**
 * The approval confirmation. Approving leaves plan mode and runs the plan, which cannot be undone from
 * the page, so it is one deliberate dialog rather than the header button's single click. The shared
 * native modal kit supplies the top layer, the explicit initial focus, and `Esc`.
 */
export function approveDialog(approval: ApprovalEffects, notes: number): string {
	// The consequences are the screen's sentence, from the screen's function (`approvalFacts`): the page
	// frames it as a dialog and the footer as an inline question, and a reader is quoted one price.
	return String(
		dialog({
			id: "approve-dialog",
			labelId: "approve-title",
			body: raw(`<div class="bf-dialog__head"><h2 id="approve-title">Approve and run the plan?</h2></div>
<div class="bf-dialog__body"><p>${approvalFacts(approval, notes)}</p><p>Pi leaves plan mode and starts the work. The comments you added are saved with the plan.</p><p class="bf-dialog__hint">Choose <strong>Approve &amp; run</strong> to go ahead, or <strong>Cancel</strong> to keep reviewing.</p></div>
<div class="bf-dialog__actions"><button type="button" class="bf-btn" id="approve-cancel" autofocus>Cancel</button><button type="button" class="bf-btn bf-btn--primary" id="approve-confirm">Approve &amp; run</button></div>`),
		}),
	);
}

/**
 * The one confirmation the page's own actions share: Save and Back to Pi open it while the review has
 * comments the file does not have. The client sets the title, sentence and accept label per action; the
 * cancel button is also the dialog's close, so Keep reviewing is the safe default the runtime focuses.
 */
export function confirmDialog(): string {
	return String(
		dialog({
			id: "confirm-dialog",
			labelId: "confirm-title",
			body: raw(`<div class="bf-dialog__head"><h2 id="confirm-title">Save and send?</h2></div>
<div class="bf-dialog__body"><p id="confirm-body"></p></div>
<div class="bf-dialog__actions"><button type="button" class="bf-btn" id="confirm-cancel" autofocus>Keep reviewing</button><button type="button" class="bf-btn bf-btn--primary" id="confirm-accept">Save and send</button></div>`),
		}),
	);
}

/**
 * The refine dialog: the page's fourth door, and the only one that asks for words.
 *
 * A direction is not a note, so it is not the composer: no block, no kind row, no quote chip, and
 * nothing kept between openings. Enter in the field is a newline; the button and Ctrl/Cmd+Enter submit.
 */
export function refineDialog(): string {
	return String(
		dialog({
			id: "refine-dialog",
			labelId: "refine-title",
			body: raw(`<div class="bf-dialog__head"><h2 id="refine-title">Refine the plan?</h2></div>
<div class="bf-dialog__body"><p>Pi rewrites the plan from what you write here. The comments you added are saved with it.</p><label class="bf-dialog__label" for="refine-text">What should change?</label><textarea class="bf-textarea bf-dialog__text" id="refine-text" rows="4" maxlength="2000" autofocus></textarea></div>
<div class="bf-dialog__actions"><button type="button" class="bf-btn" id="refine-cancel">Cancel</button><button type="button" class="bf-btn bf-btn--primary" id="refine-send">Refine</button></div>`),
		}),
	);
}

export const WEB_CONFIRM_JS = String.raw`  var pendingConfirm = null;

  function openConfirm(kind, action) {
    if (!confirmDialog || !window.bfConfirm) { action(); return; }
    pendingConfirm = action;
    var saving = kind === "save";
    var posting = kind === "post";
    confirmTitle.textContent = saving ? "Save and send?" : posting ? "Post comments?" : "Leave without saving?";
    confirmBody.textContent = saving
      ? "These comments go into the plan and Pi revises it. This page stays open and shows the revision."
      : posting
        ? "Your comments go to the plan now. The review stays open."
        : "This review has comments you have not saved. Leaving now discards them.";
    confirmAccept.textContent = saving ? "Save and send" : posting ? "Post comments" : "Leave without saving";
    window.bfConfirm.open();
  }

  if (confirmAccept) confirmAccept.addEventListener("click", function () {
    var action = pendingConfirm;
    pendingConfirm = null;
    if (window.bfConfirm) window.bfConfirm.close();
    if (action) action();
  });

  // With nothing unsaved the action runs as before; with comments the file does not have,
  // the dialog says what the action ends.
  function askSave() {
    if (saved || approved || closed || parked || asking) return;
    if (confirmNoDraft()) return;
    if (!dirty) return save();
    openConfirm("save", save);
  }

  function askCancel() {
    if (saved || approved || closed || asking) return;
    if (confirmNoDraft()) return;
    if (role !== "owner") return;
    if (!dirty) return cancel();
    openConfirm("leave", cancel);
  }

  if (saveButton) saveButton.addEventListener("click", askSave);
  if (cancelButton) cancelButton.addEventListener("click", askCancel);
`;
