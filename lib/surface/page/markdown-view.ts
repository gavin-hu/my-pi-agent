/**
 * The document's walk: one body of JavaScript, served to every page that draws a Markdown document.
 *
 * Two hosts draw one document and they are two mediums: the review builds DOM from an island of
 * scanned blocks, and the browse file view writes an HTML string on the server. They cannot share an
 * executable walk — a browser has no scanner and a server has no DOM — but they can share *this*: the
 * block half, as source, so the page that adds a document does not copy one. Browse keeps its emitter
 * (it owns sanitized raw HTML, a server-only allowance); the pages that draw into DOM import this.
 *
 * **A block is the caller's.** The walk writes a block's *content* into the element it is handed and
 * never wraps it: the review's wrapper carries the comment rail and its `data-line`, and a card's note
 * needs none, so the page that owns the anchor owns the box. A page declares the three things it may
 * differ on through `policy` — `row`, `heading`, `inline` — and every other decision is the document's.
 *
 * **No measure is written here.** Nothing in this body reads a width or sets one: a line leaves the
 * renderer whole and CSS decides whether a row folds. A container's `--measure-prose`/`--measure-wide`
 * is the page's, and a block's box is the page's; a policy that carried a number would be the second
 * vocabulary `lib/surface/web/markdown.ts` exists to prevent.
 *
 * **No markup is assembled.** Every value written is a text node or an element made by `el`; the only
 * HTML copied is the server's own `tok-*` spans, and only through `copyTokens`, which reads text and
 * those spans and nothing else. That is what keeps the walk usable on a page with `script-src 'self'`
 * and no HTML sink at all.
 *
 * The names it writes are not its own: they come from `shape` — this module's `MARKDOWN_SHAPE_MODULE_JS`
 * in `lib/surface/web/markdown.ts`, served as `kit/shape.js` — so the browse page's server renderer and
 * this body cannot drift into two documents. What they draw is held equal by a corpus in
 * `lib/surface/web/markdown.test.ts`: the same sources through both hosts, compared on block sequence,
 * each block's primitive and its text.
 */

/** What a page may differ on. Every field is optional, and an absent one is the document's default. */
export interface MarkdownPolicy {
	/**
	 * A block a page draws itself, returning `true` when it did — a plan's claim/proof row is that
	 * page's primitive and no other page has a notation for it. Absent, the walk draws every block.
	 */
	block?(container: unknown, block: unknown, source: MarkdownSource): boolean;
	/** The tag a heading is drawn as, or `null` for a page that refuses a heading ladder (a note). */
	heading?(level: number): string | null;
	/** The inline renderer, when a page needs its own link policy. Absent, the shared one is used. */
	/** The container the atoms are appended to: an element, whatever the page calls one. */
	inline?(into: unknown, text: string): void;
}

/** What a caller passes: the scan's blocks, and the fence HTML a server may have highlighted. */
export interface MarkdownSource {
	/** The blocks, in document order — the caller scanned them; this walk never splits text. */
	blocks: readonly unknown[];
	/** Server-highlighted `tok-*` HTML per block start line, for a fence the server already read. */
	code?: Readonly<Record<string, readonly string[]>>;
}

/** One block of a document, drawn into the wrapper its page owns. */
export const MARKDOWN_VIEW_JS = String.raw`  // Copy only text and tok-* spans out of server-highlighted HTML, so a code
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

  // The one place a page's inline renderer replaces the shared one, so a page with its own link
  // policy passes it once and no call site can forget.
  function text(into, value, policy) {
    var inline = policy && policy.inline ? policy.inline : renderInline;
    inline(into, value);
  }

  function renderCode(wrap, block, source, policy) {
    var body = Array.isArray(block.body) ? block.body : [];
    // The language the fence declared, above the box: the block's own fact, so the walk writes it and
    // the server emitter writes the same caption from the same reading.
    var info = block.fence && typeof block.fence.info === "string" ? block.fence.info : "";
    var language = info.split(/\s+/)[0] || "";
    if (language !== "") wrap.appendChild(el("div", shape.fence.label, language));
    var highlighted = source && source.code ? source.code[String(block.start)] : null;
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
  function renderTable(wrap, block, policy) {
    var rows = Array.isArray(block.cells) ? block.cells : [];
    var align = Array.isArray(block.align) ? block.align : [];
    var header = rows[0] || [];
    var table = el("table");
    var thead = el("thead");
    var headRow = el("tr");
    header.forEach(function (cell, index) {
      var th = el("th");
      if (align[index]) th.className = shape.table.align[align[index]] || "";
      text(th, cell, policy);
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
        text(td, cells[index] || "", policy);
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

  function renderLines(wrap, lines, policy) {
    var run = [];
    var fence = null;
    function flush() {
      var value = run.join(" ").trim();
      run = [];
      if (value === "") return;
      var paragraph = el("p");
      text(paragraph, value, policy);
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

  function renderBlock(wrap, block, source, policy) {
    var lines = Array.isArray(block.lines) ? block.lines : [];
    // A page's own primitive first: a plan's row is a notation only that page reads, so the page
    // draws it and says so, and the walk never learns what a row is.
    if (policy && policy.block && policy.block(wrap, block, source)) return;
    if (block.kind === "heading") {
      var level = Math.min(6, Math.max(1, Number(block.level) || 1));
      var tag = policy && policy.heading ? policy.heading(level) : "h" + level;
      // A heading a page refuses is the paragraph it would otherwise be: a card's note cannot carry
      // a title louder than the card's own.
      if (tag) {
        var heading = el(tag);
        text(heading, String(block.text === undefined ? lines.join(" ") : block.text), policy);
        wrap.appendChild(heading);
        return;
      }
    } else if (block.kind === "code") {
      renderCode(wrap, block, source, policy);
      return;
    } else if (block.kind === "table") {
      renderTable(wrap, block, policy);
      return;
    } else if (block.kind === "hr") {
      wrap.appendChild(el("hr"));
      return;
    } else if (block.kind === "quote") {
      var quote = el("blockquote");
      var quoted = Array.isArray(block.quote) ? block.quote : lines;
      // A quoted command or a quoted paragraph list is a block inside the quote, not a sentence with
      // fence marks in it: the quote is drawn from the same splitter a step's continuation uses.
      renderLines(quote, quoted, policy);
      wrap.appendChild(quote);
      return;
    } else if (block.kind === "list") {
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
      var cell = el("li");
      // A split list restarts at 1, so an item carries the number its own marker wrote — a step
      // marked 3. and one marked 1) alike, which is why the digits are read out of the marker
      // rather than the marker converted as a number.
      if (ordered) {
        var number = parseInt(String(item.marker), 10);
        if (number > 0) cell.value = number;
      }
      // Only a nested item states an indent: a top-level one leaves the marker where the kit
      // puts it, so a plain bullet's text and a task's own text keep the one left edge. The step is
      // the kit's list indent (1.4em), so a plan and a README nest by the same amount.
      var depth = Math.floor(Number(item.indent) / 2);
      if (depth > 0) cell.style.marginLeft = String(depth * 1.4) + "em";
      if (item.task === "done" || item.task === "open") {
        var done = item.task === "done";
        cell.className = shape.task.item;
        var check = el("input", shape.task.check);
        check.type = "checkbox";
        check.setAttribute("disabled", "");
        if (done) check.setAttribute("checked", "");
        cell.appendChild(check);
      }
      text(cell, rest, policy);
      if (split) renderLines(cell, continuation, policy);
      open.appendChild(cell);
      return;
    }
    var paragraph = el("p");
    text(paragraph, lines.join(" "), policy);
    wrap.appendChild(paragraph);
  }

  // A whole document, for a page that draws one into a box rather than a block at a time. The blocks
  // arrive scanned: this walk never splits text, so a page's anchor and a corpus row agree about what
  // a block is. Blank lines and raw HTML draw nothing — a blank line is an anchor's neighbour and raw
  // HTML is a server's sink, not a client's.
  function renderMarkdown(container, source, policy) {
    var blocks = source && Array.isArray(source.blocks) ? source.blocks : [];
    blocks.forEach(function (block) {
      if (!block || block.kind === "blank" || block.kind === "html") return;
      renderBlock(container, block, source, policy);
    });
  }

  // Prose a page holds as text rather than as blocks — a card's note — read by the same line splitter
  // a quote's body is: a blank line ends a paragraph and a fence is drawn as one, so a note that names
  // a command reads like the document it was typed as. A document's blocks stay the caller's: the scan
  // is not done twice, and this is the one-block case a note is.
  function renderProse(container, text, policy) {
    var value = text === undefined || text === null ? "" : String(text);
    renderLines(container, value.split("\n"), policy);
  }`;

/**
 * {@link MARKDOWN_VIEW_JS} as a served module, for a page that imports its kit.
 *
 * The same three reads the fragment has in a page's scope: `el` from the runtime beside it, and
 * `renderInline` and `shape` from the kit modules a page already loads. `copyTokens`, `isFence` and
 * `text` stay private — they are the walk's own decisions, not a page's tools.
 */
export const MARKDOWN_VIEW_MODULE_JS = `import { el } from "./runtime.js";\nimport { renderInline } from "./inline.js";\nimport { shape } from "./shape.js";\n\n${MARKDOWN_VIEW_JS}\n\nexport { renderBlock, renderMarkdown, renderProse };\n`;

/**
 * The policy a card's note draws with: a note is prose in a card, so it takes no heading ladder and
 * no plan row, and nothing else about it is the note's own.
 *
 * It is a fragment rather than a value for the same reason the walk is: the board's page is a string a
 * browser runs, so a policy it passes has to cross as source too.
 */
export const NOTE_POLICY_JS = `  var notePolicy = {
    heading: function () { return null; },
    row: function () { return null; }
  };`;
