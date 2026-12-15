/**
 * The plan's own block primitive: a line the file already spells as two cells.
 *
 * A claim and the proof that shows it, a mark and the path it changes — a plan writes these as a
 * pipe row, the plan's shape rules decide which primitive the section gives it, and the review draws
 * it as two cells rather than as prose because the proof is a column beside the claim. None of that
 * is a *document's*: no other page has a notation for a row, so the walk that draws every other block
 * deliberately knows nothing about this one, and the page that owns the notation draws it.
 *
 * It sits beside the page's own block wiring for that reason, and it keeps its names — `bf-row`, its
 * two cells, and the `data-primitive`/`data-mark` hooks its sheet styles — because those are this
 * page's vocabulary, checked by this page's class contract, not the kit's.
 */

export const WEB_ROW_JS = String.raw`  // A row the plan's shape rules already read: the server decided the primitive and the cells, so the
  // page lays out what it was handed and parses no plan text. A block of two lines never arrives as a
  // row, which is what keeps a comment anchored to the line it was written on.
  function renderRow(wrap, row) {
    var cells = row.cells;
    var box = el("div", "bf-row");
    box.setAttribute("data-primitive", String(row.primitive || ""));
    if (row.primitive === "by-mark") box.setAttribute("data-mark", String(cells[0] || ""));
    if (row.check === "unchecked" || row.check === "checked") {
      box.setAttribute("data-check", row.check);
      var check = el("input", "md-check");
      check.type = "checkbox";
      check.setAttribute("disabled", "");
      if (row.check === "checked") check.setAttribute("checked", "");
      box.appendChild(check);
    }
    for (var index = 0; index < cells.length; index++) {
      var cell = el("span", index === 0 ? "bf-row__cell bf-row__cell--lead" : "bf-row__cell bf-row__cell--proof");
      renderInline(cell, String(cells[index] === undefined ? "" : cells[index]));
      box.appendChild(cell);
    }
    wrap.appendChild(box);
  }

  // The block policy the review hands the walk: a block the plan spells as two cells is this page's
  // row, and everything else is the document's.
  function drawRow(wrap, block) {
    if (!Array.isArray(block.rowCells) || block.rowCells.length !== 2) return false;
    renderRow(wrap, { primitive: block.primitive, cells: block.rowCells, check: block.check });
    return true;
  }`;
