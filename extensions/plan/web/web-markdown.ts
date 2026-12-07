/**
 * The block half of the plan review's Markdown: tables, fenced code, headings, quotes,
 * and lists.
 *
 * It is a fragment of the same IIFE `web-client.ts` ships (`WEB_MARKDOWN_JS` is
 * interpolated into `REVIEW_CLIENT_JS`), kept in its own module so the client's
 * event wiring and its document rendering are read one at a time. The text inside a
 * block is rendered by `renderInline`, which crosses from `lib/shared/markdown/inline.ts` with
 * the board's card notes — one inline grammar and one link policy for both pages.
 *
 * Every value it writes is a DOM text node: plan and comment text never becomes markup,
 * and the only HTML it copies is the server's own `tok-*` spans.
 *
 * The names it writes are not its own: they come from `shape` (`kit/shape.js`), the served copy of
 * `lib/surface/web/markdown.ts`'s one table, so the browse page's server renderer and this body cannot
 * drift into two documents. Nothing here is handed a width — a line is written whole, and CSS decides
 * whether a row folds.
 */

export const WEB_MARKDOWN_JS = String.raw`  // Copy only text and tok-* spans out of server-highlighted HTML, so a code
  // line can never introduce markup even though it arrives as a string.
  function copyTokens(from, to) {
    Array.prototype.forEach.call(from.childNodes, function (node) {
      if (node.nodeType === 3) { to.appendChild(document.createTextNode(node.nodeValue)); return; }
      if (node.nodeType === 1 && node.tagName === "SPAN" && /^tok-/.test(node.className || "")) {
        var span = el("span", node.className);
        copyTokens(node, span);
        to.appendChild(span);
        return;
      }
      to.appendChild(document.createTextNode(node.textContent || ""));
    });
  }

  function renderCode(wrap, block) {
    var body = Array.isArray(block.body) ? block.body : [];
    var highlighted = data.code && data.code[String(block.start)];
    var pre = el("pre");
    var code = el("code");
    if (Array.isArray(highlighted)) {
      body.forEach(function (line, index) {
        var span = el("span", shape.fence.line);
        var html = highlighted[index];
        if (html) {
          try { copyTokens(new DOMParser().parseFromString(html, "text/html").body, span); }
          catch (error) { span.textContent = line; }
        } else {
          span.textContent = line;
        }
        code.appendChild(span);
        if (index < body.length - 1) code.appendChild(document.createTextNode("\n"));
      });
    } else {
      code.textContent = body.join("\n");
    }
    pre.appendChild(code);
    wrap.appendChild(pre);
  }

  // The table's cells and alignment came with the block: the scan split the row and read the
  // delimiter, so the page only draws what it was handed.
  function renderTable(wrap, block) {
    var rows = Array.isArray(block.cells) ? block.cells : [];
    var align = Array.isArray(block.align) ? block.align : [];
    var header = rows[0] || [];
    var table = el("table");
    var thead = el("thead");
    var headRow = el("tr");
    header.forEach(function (cell, index) {
      var th = el("th");
      if (align[index]) th.className = shape.table.align[align[index]] || "";
      renderInline(th, cell);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = el("tbody");
    rows.slice(1).forEach(function (cells) {
      var tr = el("tr");
      header.forEach(function (unused, index) {
        var td = el("td");
        if (align[index]) td.className = shape.table.align[align[index]] || "";
        renderInline(td, cells[index] || "");
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    var frame = el("div", shape.table.frame);
    var scroll = el("div", shape.table.wrap);
    scroll.appendChild(table);
    frame.appendChild(scroll);
    wrap.appendChild(frame);
  }

  // A line the file already spells as two cells — a claim and the proof beside it, a mark and the
  // path it changes — drawn in the row's own frame. The server decided the primitive and the cells,
  // so the page lays out what it was handed and parses no plan text; a block of two lines never
  // arrives as a row, which is what keeps a comment anchored to the line it was written on.
  function renderRow(wrap, block) {
    var cells = block.rowCells;
    var row = el("div", "bf-row");
    row.setAttribute("data-primitive", String(block.primitive || ""));
    if (block.primitive === "by-mark") row.setAttribute("data-mark", String(cells[0] || ""));
    for (var index = 0; index < cells.length; index++) {
      var cell = el("span", index === 0 ? "bf-row__cell bf-row__cell--lead" : "bf-row__cell bf-row__cell--proof");
      renderInline(cell, String(cells[index] === undefined ? "" : cells[index]));
      row.appendChild(cell);
    }
    wrap.appendChild(row);
  }

  // A step's continuation and a quote's body arrive as lines, and a block can still begin inside
  // them: a fence is a block, and a blank line ends a paragraph. The page splits on those two things
  // rather than on every construct, because a plan's step is a sentence with a command under it, not
  // a document of its own.
  // Three backticks, spelled so this fragment can stay a template literal: no backtick may appear in
  // one, which is the rule the inline renderer beside this file already keeps.
  var FENCE_MARK = String.fromCharCode(96, 96, 96);

  function isFence(line) {
    if (line.indexOf(FENCE_MARK) !== 0) return false;
    return /^[\w-]*$/.test(line.slice(3));
  }

  function renderLines(wrap, lines) {
    var run = [];
    var fence = null;
    function flush() {
      var text = run.join(" ").trim();
      run = [];
      if (text === "") return;
      var paragraph = el("p");
      renderInline(paragraph, text);
      wrap.appendChild(paragraph);
    }
    function drawFence() {
      var pre = el("pre");
      var code = el("code");
      code.textContent = fence.join("\n");
      pre.appendChild(code);
      wrap.appendChild(pre);
      fence = null;
    }
    lines.forEach(function (line) {
      var trimmed = String(line).trim();
      var opens = isFence(trimmed);
      if (fence === null && opens) {
        flush();
        fence = [];
        return;
      }
      if (fence !== null) {
        if (opens) drawFence();
        else fence.push(String(line));
        return;
      }
      if (trimmed === "") {
        flush();
        return;
      }
      run.push(trimmed);
    });
    if (fence !== null) drawFence();
    flush();
  }

  // Whether a continuation holds a block of its own: a fence, or a paragraph break. A step that is one
  // sentence with a wrapped line keeps the single run it always had, so nothing gains a paragraph gap.
  function holdsBlocks(lines) {
    var fence = false;
    for (var index = 0; index < lines.length; index++) {
      var trimmed = String(lines[index]).trim();
      if (isFence(trimmed)) fence = true;
      else if (!fence && trimmed === "") return true;
    }
    return fence;
  }

  function renderBlockContent(wrap, block) {
    var lines = Array.isArray(block.lines) ? block.lines : [];
    if (Array.isArray(block.rowCells) && block.rowCells.length === 2) { renderRow(wrap, block); return; }
    if (block.kind === "heading") {
      var level = Math.min(6, Math.max(1, Number(block.level) || 1));
      var heading = el("h" + level);
      renderInline(heading, String(block.text === undefined ? lines.join(" ") : block.text));
      wrap.appendChild(heading);
      return;
    }
    if (block.kind === "code") { renderCode(wrap, block); return; }
    if (block.kind === "table") { renderTable(wrap, block); return; }
    if (block.kind === "hr") { wrap.appendChild(el("hr")); return; }
    if (block.kind === "quote") {
      var quote = el("blockquote");
      var quoted = Array.isArray(block.quote) ? block.quote : lines;
      // A quoted command or a quoted paragraph list is a block inside the quote, not a sentence with
      // fence marks in it: the quote is drawn from the same splitter a step's continuation uses.
      renderLines(quote, quoted);
      wrap.appendChild(quote);
      return;
    }
    if (block.kind === "list") {
      // One item, one list: the block is what a comment anchors to, so its rail must sit on the
      // item it names. The page shuts the kit's gap between two lists, so a run drawn item by
      // item still reads as one, and this keeps only what a plan knows — how deep the item sits
      // and which of its steps the file has ticked.
      var item = block.item || {};
      var ordered = item.ordered === true;
      var open = el(ordered ? "ol" : "ul");
      wrap.appendChild(open);
      var rest = String(item.content === undefined ? lines.join(" ") : item.content);
      // A continuation line is the item's own text, so it hangs under it rather than opening
      // a paragraph of its own — until it holds a block of its own.
      var continuation = lines.slice(1);
      var split = holdsBlocks(continuation);
      if (!split) {
        for (var n = 0; n < continuation.length; n++) {
          if (String(continuation[n]).trim()) rest += " " + String(continuation[n]).trim();
        }
      }
      var row = el("li");
      // A split list restarts at 1, so an item carries the number its own marker wrote — a step
      // marked 3. and one marked 1) alike, which is why the digits are read out of the marker
      // rather than the marker converted as a number.
      if (ordered) {
        var number = parseInt(String(item.marker), 10);
        if (number > 0) row.value = number;
      }
      // Only a nested item states an indent: a top-level one leaves the marker where the kit
      // puts it, so a plain bullet's text and a task's own text keep the one left edge. The step is
      // the kit's list indent (1.4em), so a plan and a README nest by the same amount.
      var depth = Math.floor(Number(item.indent) / 2);
      if (depth > 0) row.style.marginLeft = String(depth * 1.4) + "em";
      if (item.task === "done" || item.task === "open") {
        var done = item.task === "done";
        row.className = shape.task.item;
        var check = el("input", shape.task.check);
        check.type = "checkbox";
        check.setAttribute("disabled", "");
        if (done) check.setAttribute("checked", "");
        row.appendChild(check);
      }
      renderInline(row, rest);
      if (split) renderLines(row, continuation);
      open.appendChild(row);
      return;
    }
    var paragraph = el("p");
    renderInline(paragraph, lines.join(" "));
    wrap.appendChild(paragraph);
  }
`;
