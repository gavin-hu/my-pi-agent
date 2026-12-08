/**
 * The whole-file link, as a fragment of the page's one script: each head's link kept where the
 * reader stands.
 *
 * Its own fragment rather than a part of the place because it is the place as an *address*, not as a
 * cursor: the server draws the link at a file's first changed line, and this is the one writer that
 * moves it to the line the reader is actually reading. `syncViewFile` is called from `writePlace` —
 * the one tail every cursor change already runs — and reaches the cursor through `cursor`/`cursorAnchor`
 * in the shared closure rather than holding a second copy of it.
 *
 * The seed is read once, on the first pass, because the attribute it was read from is the one being
 * rewritten: a link that went back to its seed on every key move would forget the line the address
 * named. Only `line` is ever rewritten — `back` is the server's, so a key press cannot cost the link
 * its provenance.
 */
export const REVIEW_VIEWFILE_JS = String.raw`  /** Each head's whole-file link as the server drew it, keyed by the section's path. */
  var viewFileSeeds = {};

  /**
   * Point each head's link at the reader's line, or back at the file's first changed one.
   *
   * A cursor in one file is not the other files' business: a section the cursor is not in keeps the
   * href the server drew, which is where that file's whole view belongs.
   */
  function syncViewFile() {
    sections().forEach(function (section) {
      var link = section.querySelector(".rv-file__acts a[href*='/file?']");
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
