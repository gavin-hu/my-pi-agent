/**
 * The whole-file mode's place, as a fragment of the page's one script: the line the mode was opened
 * at, and each diff head's link kept where the reader stands.
 *
 * Two jobs, one subject. The **line** is the address's: `?line=` names the row the mode was opened on,
 * so the fragment marks it and brings it into view once, before the reader scrolls anywhere. The
 * **link** is the diff's: the server draws each head at a file's first changed row, and this is the one
 * writer that moves it to the line the reader is actually reading. `syncViewFile` is called from
 * `writePlace` — the one tail every cursor change already runs — and reaches the cursor through
 * `cursor`/`cursorAnchor` in the shared closure rather than holding a second copy of it.
 *
 * The seed is read once, on the first pass, because the attribute it was read from is the one being
 * rewritten: a link that went back to its seed on every key move would forget the line the address
 * named.
 */
export const REVIEW_VIEWFILE_JS = String.raw`  /**
   * The row the whole-file mode was asked for: marked, and brought into view.
   *
   * The server draws the panel and knows the side's line count; the address knows the line. This is
   * where the two meet, and it runs once — a reader who scrolls afterwards is not dragged back.
   */
  function landWholeLine() {
    if (typeof document === "undefined" || typeof location === "undefined") return;
    var panel = document.querySelector("pre.bf-code--numbered");
    if (!panel) return;
    var asked = Number(new URL(location.href).searchParams.get("line") || "");
    if (!asked) return;
    var row = panel.querySelectorAll(".bf-code__line")[asked - 1];
    if (!row) return;
    row.setAttribute("data-at", "true");
    row.scrollIntoView({ block: "center" });
  }
  landWholeLine();

  /** Each head's whole-file link as the server drew it, keyed by the section's path. */
  var viewFileSeeds = {};

  /**
   * Point each head's link at the reader's line, or back at the file's first changed one.
   *
   * A cursor in one file is not the other files' business: a section the cursor is not in keeps the
   * href the server drew, which is where that file's whole view belongs.
   */
  function syncViewFile() {
    sections().forEach(function (section) {
      var link = section.querySelector(".rv-file__acts a[href*='whole=1']");
      if (!link) return;
      var path = section.getAttribute("data-path");
      if (!Object.prototype.hasOwnProperty.call(viewFileSeeds, path)) {
        viewFileSeeds[path] = link.getAttribute("href") || "";
      }
      var seed = viewFileSeeds[path];
      var at = cursor && cursor.path === path ? cursorAnchor() : null;
      var want = seed;
      if (at) {
        try {
          var url = new URL(seed, location.href);
          url.searchParams.set("line", String(at.line));
          want = url.pathname + url.search;
        } catch (error) {
          want = seed;
        }
      }
      if (link.getAttribute("href") !== want) link.setAttribute("href", want);
    });
  }
`;
