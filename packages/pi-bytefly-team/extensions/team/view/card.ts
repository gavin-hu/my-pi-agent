/**
 * One card's face: the title, the facts a reader acts on, and the three marks that say
 * where they have been, where they are, and what a peer just moved.
 *
 * It is a fragment of the client bundle like `team.ts` and `dialog.ts`, and it reads the
 * helpers the renderer publishes — the element builder, the chip, the age, the count's
 * wording, and the reason rule spliced in from `lib/record/workflow/reason.ts` — so no rule about a
 * card is stated twice.
 *
 * Two of the face's facts are longer than it can draw: the title in its two-line clamp and
 * the hints past its third path. Each is on a hover title for the pointer, and each is named
 * by the title button's `aria-describedby` for the keyboard, because `j`/`k` walks cards by
 * focusing that button and never hovers anything.
 *
 * The reason is two facts in one node, and the node is on every card: a *state* — what the card
 * owes somebody, or the dependency it has stopped waiting on — is drawn on the row above the
 * footer, and a *note* is not, because a note is prose; it stays in that row as text only a
 * description reads. Either way the whole sentence is
 * the row's hover and the title button's description, so the keyboard and a screen reader reach it,
 * and the dialog prints it in full.
 *
 * Every value arrives as `textContent`, never as markup: a title is model-written and a
 * note is anything a person typed.
 */

export const BOARD_CARD_JS = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var chipNode = board.chipNode;
  var kindLabel = board.kindLabel;
  var ago = board.ago;
  var ageWords = board.ageWords;
  var plural = board.plural;
  var reasonFor = board.reasonFor;
  var reasonTone = board.reasonTone;

  /** Path chips a lane card shows before it counts the rest. */
  var PATH_CHIPS = 3;
  /**
   * The class each priority wears.
   *
   * Both levels are named here rather than one class with a modifier decided at the call
   * site, because this table is what the class contract compares with the stylesheet: a
   * level with no rule, or a rule with no level, fails there instead of in a screenshot.
   * The dialog's head wears the same word, so the table is published rather than restated:
   * a level added here reaches the face and the record beside it.
   */
  var PRIORITY_CLASS = { high: N.rowPriorityHigh, low: N.rowPriorityLow };

  /**
   * A moment's age as a span the ticker rewrites — the one definition of a stamp.
   *
   * The wording is the fact the moment belongs to ("approved {age}"), on the title so two ages on one
   * card can be told apart; the third argument is the caller's trailing alignment, because a Team-tab
   * row ends with its age and a card's meta line does not.
   */
  function stamp(at, wording, edge) {
    var age = ago(at);
    var node = el("span", edge ? N.stamp : "", age);
    node.setAttribute("data-at", String(at));
    if (wording === undefined) return node;
    node.setAttribute("data-at-title", wording);
    node.title = sentence(wording, age);
    return node;
  }

  /** "3h", "just now" — the age a stamp is drawn with, in the words lib/format.ts owns. */
  function sentence(wording, age) {
    return wording.replace("{age}", ageWords(age));
  }

  /**
   * A group's own wording, filled with the age its stamp inside it draws.
   *
   * A pill's word is static and its age is not, so the label is *derived* from the stamp rather than
   * written beside it: a label set once at build freezes at "working 18m" while the ticker moves the
   * text on to 25m, and a reader who hears the row is then told a clock nobody is looking at. The
   * group's own template supplies the words, filled with the *drawn* age: "working {age}" is a
   * duration, so it takes "18m"/"now" — not the moment phrase ageWords would make of it ("18m
   * ago"). One string serves the hover and the spoken name; a group with no stamp is left alone
   * rather than given an invented name.
   *
   * Called where the group is built and again by every tick: one body, two callers, and no second copy
   * of a moving fact. data-at-label is the hook the ticker finds such a group by.
   */
  function speak(node) {
    var template = node.getAttribute("data-at-label");
    if (template === null) return;
    var stamp = node.querySelector("[data-at]");
    if (stamp === null) return;
    var words = template.replace("{age}", ago(Number(stamp.getAttribute("data-at"))));
    node.setAttribute("aria-label", words);
    node.title = words;
  }

  /** Every group the ticker keeps honest: the ones carrying a template its age fills. */
  function speakAll() {
    var nodes = document.querySelectorAll("[data-at-label]");
    for (var i = 0; i < nodes.length; i++) speak(nodes[i]);
  }

  /**
   * A reason sentence as a node: a stamp when it carries an age, plain text when it does not.
   *
   * One body for the three surfaces that print it — the card face, the dialog, and the lead's
   * queue — because the age is the one part of a sentence that moves without a frame, and a
   * second copy is a second place to forget the stamp.
   */
  function reasonNode(reason) {
    if (reason === undefined) return undefined;
    if (reason.at === undefined) return document.createTextNode(reason.text);
    // A sentence stamp, not an age stamp: the meta line prints the age alone, and this prints the
    // whole sentence with the age inside it, so the ticker has to know which it is.
    var node = el("span", "", sentence(reason.wording, ago(reason.at)));
    node.setAttribute("data-at", String(reason.at));
    node.setAttribute("data-at-title", reason.wording);
    node.setAttribute("data-at-sentence", "1");
    node.title = sentence(reason.wording, ago(reason.at));
    return node;
  }

  board.reasonNode = reasonNode;

  /**
   * What one face is drawn from: the inputs its builder reads, and nothing the ticker moves.
   *
   * The card's own revision carries every field its file writes, and the two edges carry what the
   * rest of the board decides — a blocker finished in another lane moves this face's sentence
   * without moving this file. The holder's two words are the frame's rather than the card's: a
   * session renamed on the bus changes the word this face prints and no card file at all, so a key
   * of revisions alone left the old name standing until a neighbour moved.
   *
   * The age is deliberately absent: the meta line prints one and refreshAges rewrites it in place
   * every tick, so a key that covered the drawn text would rebuild every card a minute. The rule
   * for any fact added below is the same — name the input, never the sentence.
   *
   * The collision is an input of that kind: a peer going live, quiet, or naming this path in an
   * edit moves no card of this one, and the mark on the hint is a fact the frame decided.
   */
  function faceSig(view, card, peers) {
    var holder =
      card.owner === undefined
        ? ""
        : board.nameOf(view, card.owner) + "\u0000" + board.addressOf(view, card.owner);
    return card.id + ":" + card.rev + "|" + (card.waits || "") + "|" + (card.dependents || "") + "|" + holder + "|clash:" + clashSig(peers);
  }

  /** The collision half of a face's key: each hint a peer names, and which cards name it. */
  function clashSig(peers) {
    if (peers === undefined) return "";
    var hints = Object.keys(peers).sort();
    var said = [];
    for (var i = 0; i < hints.length; i++) said.push(hints[i] + "=" + peers[hints[i]].slice().sort().join("+"));
    return said.join(",");
  }

  /** The one line under a card's meta: why it sits where it does. */
  function reasonOf(card) {
    // An order is the strongest reason a card is not being worked on, and the one a
    // reader cannot see from the lane. The sentence is the snapshot's, so this line and
    // the tool's refusal name one list.
    if (card.waits !== undefined) return { text: "waits on " + card.waits, kind: "waiting" };
    // The same edge read the other way, for the pool card that has stopped waiting. The record
    // has already dropped a shelf and an offer, so both still outrank this; what is left beneath
    // it is a note, which is history and yields to the one fact that decides what happens next.
    if (card.ready !== undefined) return { text: "ready \u2014 waited on " + card.ready, kind: "ready" };
    return reasonFor(card, ago);
  }

  /**
   * The sentence a hint wears when another live session's card names it too.
   *
   * The verb is *names*, never *holds*: the page draws the cards, so what it knows is that a peer's
   * card points at this path — the claim a board door refuses over is that door's own sentence, and
   * it stays there. The lane rides along because a hint in plan is intent and one in execute is
   * work in progress, and the reader is deciding between the two.
   *
   * One body for the two surfaces that draw a path list — the face and the opened record — so the
   * sentence a reader hovers cannot differ from the one a screen reader hears.
   */
  function hintNote(view, ids) {
    var said = [];
    for (var i = 0; i < ids.length; i++) {
      var card = board.findCard(view, ids[i]);
      if (card === undefined) continue;
      var who = card.owner === undefined ? "" : board.nameOf(view, card.owner);
      var lane = board.laneOf(view, card.lane);
      var word = lane === undefined ? card.lane : lane.label;
      var why = who === "" ? word : who + ", " + word;
      said.push("#" + ids[i] + " (" + why + ")");
    }
    return said.length === 0 ? "" : "also named by " + said.join(", ");
  }
  board.hintNote = hintNote;

  /**
   * A path hint, or the +N chip that points at the rest.
   *
   * The hints past the third are the ones a reader needs before opening anything, so they
   * are not dropped: the chip carries them on its hover one per line, and the list holds
   * them again as text a screen reader reads, which is the whole of what the chip counts.
   *
   * The peers map is the frame's collision map for this card, hint by hint: a hint another live session's
   * card names too wears the warn tone, and the sentence saying which is on its hover and in the list
   * after it, because the mark is a colour and a keyboard reader never hovers one.
   */
  function paths(card, limit, peers) {
    var list = el("ul", N.rowPaths);
    list.id = "card-paths-" + card.id;
    // Once per list: a card names a handful of paths, and the note is the same sentence for both
    // halves below — the hints drawn and the ones the count hides.
    var notes = {};
    for (var n = 0; n < card.paths.length; n++) {
      if (peers === undefined || peers[card.paths[n]] === undefined) continue;
      notes[card.paths[n]] = hintNote(board.view, peers[card.paths[n]]);
    }
    var shown = card.paths.slice(0, limit);
    for (var i = 0; i < shown.length; i++) {
      var item = el("li", "");
      var clash = notes[shown[i]] === undefined ? "" : notes[shown[i]];
      var hint = clash === "" ? chipNode({ label: shown[i] }) : chipNode({ label: shown[i], tone: "warn" });
      // A path longer than the card elides, and the whole of it is on the hover title: the card is
      // often the only place its hints are read before opening the record. A collision follows the
      // path rather than replacing it, because the path is what was hovered.
      hint.title = shown[i];
      if (clash !== "") hint.title = shown[i] + " \u2014 " + clash;
      item.appendChild(hint);
      if (clash !== "") item.appendChild(el("span", "sr-only", clash));
      list.appendChild(item);
    }
    if (card.paths.length > limit) {
      var beyond = card.paths.slice(limit);
      var said = [];
      for (var b = 0; b < beyond.length; b++) {
        if (notes[beyond[b]] !== undefined) said.push(beyond[b] + " \u2014 " + notes[beyond[b]]);
      }
      // A collision behind the count is still a collision, so the marker wears the tone too and its
      // hover names what it is hiding: a card of five hints whose fourth collides read as clean.
      // The marker trails the row: with the hints before it on the line, it sits at the end of
      // what they left, and it is not a chip a wrap can leave alone on a line of its own.
      var rest = el("li", N.rowMore);
      var more = said.length === 0 ? chipNode({ label: "+" + beyond.length }) : chipNode({ label: "+" + beyond.length, tone: "warn" });
      more.title = beyond.join("\n");
      if (said.length > 0) more.title += "\n" + said.join("\n");
      // The count is a shape, not a word: what it counts is in the list below it, and a
      // reader is owed the hints rather than "+3".
      more.setAttribute("aria-hidden", "true");
      rest.appendChild(more);
      list.appendChild(rest);
      for (var j = 0; j < beyond.length; j++) {
        // The hint is the line, and a collision joins it rather than replacing it: a reader who hears
        // the list hears the same sentence the hover carries.
        var listed = notes[beyond[j]] === undefined ? beyond[j] : beyond[j] + " \u2014 " + notes[beyond[j]];
        list.appendChild(el("li", "sr-only", listed));
      }
    }
    return list;
  }

  /** Whether the reader is dragging a selection, which a click at the end of it would clear. */
  function textSelected() {
    var selection = window.getSelection ? window.getSelection() : null;
    return selection !== null && String(selection) !== "";
  }

  /** One card in its lane, with the frame's collision map for it. */
  function cardNode(card, peers) {
    var item = el("li", "bf-row " + N.row);
    item.setAttribute("data-card", card.id);
    // The key this face was drawn from, read by board.drawFaces: the node a frame keeps is the one
    // whose key did not move, and with the node the reader keeps their selection, hover and focus.
    item.setAttribute("data-key", faceSig(board.view, card, peers));
    item.setAttribute("data-lane", card.lane);
    // The design page's plan card wears a 2px brand rule above it, and a plan card is the one card
    // here whose own sheet is a contract being written: it takes the record's opt-in attribute, so
    // the stripe over a note is one card's statement and never the lane's default.
    if (card.lane === "plan") item.setAttribute("data-rule", "brand");
    item.setAttribute("data-rev", String(card.rev));
    // A note draws no mark of its own: the column says the lane, the paper says it again, and
    // the glyph a row used to lead with was a third copy of the same fact. The Team tab's rows
    // keep theirs, where a tone is the only thing that ranks one against another.
    var body = el("div", N.rowBody);
    item.appendChild(body);

    /** The face's clipped text, by id: what the title button describes. */
    var described = [];

    // What the note is, before what it says: its number, what kind of work it is (with its
    // breaking marker inside the same label), and the order it is in. A card that recorded
    // neither kind nor order draws only its number, because the face says what the record says
    // and never a guess. This is the line a reader sorts a lane by, so it is the first one.
    var top = el("p", N.rowTop);
    top.appendChild(el("span", "bf-row__id", "#" + card.id));
    var kind = kindLabel(card);
    if (kind !== undefined) top.appendChild(kind);
    if (card.priority !== "normal") {
      top.appendChild(el("span", N.rowPriority + " " + PRIORITY_CLASS[card.priority], card.priority));
    }
    body.appendChild(top);

    var head = el("p", N.rowHead);
    // The title is the page's only focusable thing inside a card, so Enter and the focus
    // ring have one home; the card around it is the larger target for a pointer. A native
    // button's Enter and Space arrive as a click that bubbles to the card, so the card is
    // the one handler and the button needs none.
    var title = el("button", "bf-row__title", card.title);
    title.type = "button";
    // It opens the card's record, and it says so: the sheet writes its state on the element that
    // opened it, and only an element declaring a popup is written to.
    title.setAttribute("aria-haspopup", "dialog");
    // The id outlives the node: a frame rebuilds a lane when any face in it moves, and a dialog
    // opened from this button is restored to the card by looking the id up again.
    title.id = "card-title-" + card.id;
    head.appendChild(title);
    body.appendChild(head);
    item.addEventListener("click", function () {
      // A drag that ends on a card is a reader selecting a title to copy, not opening it.
      if (textSelected()) return;
      board.openCard(card.id);
    });

    var meta = el("p", "bf-row__meta");
    // The note's last line: whose it is at one end, and when it was last written with the history
    // beside it at the other. A card nobody holds draws no holder word: the pool is the lane that
    // says so — the lane is derived from a missing owner — and the word was the same on every card
    // in it, so the stamp opens the line instead. The holder is a name and not a chip — a chip with
    // a leading bar is the shape a path wears, and who holds a card is not where the work is. The
    // address stays on the hover when it differs, because that is what a peer sends to.
    if (card.owner !== undefined) {
      var heldBy = board.nameOf(board.view, card.owner);
      var address = board.addressOf(board.view, card.owner);
      // The ring is the holder's turn, drawn on every held card and inked only while the session is inside
      // one: the box is reserved in both states, so a turn starting never moves the name beside it. The
      // mark is the kit's bf-spin, inked by the tone it wears rather than by a colour rule of this
      // page's. It carries no text of its own — the sentence is the row's description below, from the one
      // resolver the Agents column reads (#1357).
      meta.appendChild(el("span", N.rowSpin + " bf-spin bf-tone--success", ""));
      var owner = el("span", N.rowOwner, heldBy);
      // The address stays one hover away and never on the line: it is what a peer sends to, and the
      // name is what a reader knows — the shape #1059 gave the Agents column. Both words come from the
      // same row (#1085): the card's own label is the word its write knew, and a session that renamed
      // since would otherwise hover a word nothing answers.
      if (heldBy !== address) owner.title = "Addressed as " + address + " on the bus.";
      meta.appendChild(owner);
      if (card.working === true) {
        var mate = board.teammateOf(board.view, card.owner);
        var said = board.wordOf(mate === undefined ? { state: "live" } : mate);
        // The words, not a stamp: a stamp draws the age alone and keeps the wording on its title, and
        // this sentence is read rather than hovered.
        var turn = said.at === undefined ? said.word : board.sentence(said.wording, board.ago(said.at));
        var working = el("span", "sr-only", heldBy + " \u2014 " + turn);
        working.id = "card-working-" + card.id;
        meta.appendChild(working);
        described.push(working.id);
      }
    }
    // The stamp is the age of the lane, not of the last write. updatedAt moves on every write, so a
    // card three days into blocked read "5m" the moment somebody filed a note against it -- the one
    // fact a reader is deciding on, misreported by the one stamp on the face. The record's transition
    // log answers it (card.since), and a card written before the log existed keeps the write age
    // rather than have this invent a lane age out of a different fact.
    var since = card.since;
    var drawnAt = since === undefined ? card.updatedAt : since;
    meta.appendChild(
      since === undefined ? board.stamp(drawnAt, "updated {age}") : board.stamp(drawnAt, "in this lane {age}")
    );
    // A card with ten notes and a card with none drew the same face, and the notes are the
    // card's history: the count says how much is there. The last note's own age earns a place
    // only when it reads differently from the age beside it — so the comparison is the moment the
    // stamp draws, and a card noted an hour ago but sitting three days in its lane says both.
    if (card.notes.length > 0) {
      var last = card.notes[card.notes.length - 1];
      var notes = el("span", N.rowNotes, plural(card.notes.length, "note"));
      if (ago(last.at) !== ago(drawnAt)) {
        notes.appendChild(document.createTextNode(" \u00b7 "));
        notes.appendChild(board.stamp(last.at, "last note {age} by " + last.by));
      }
      meta.appendChild(notes);
    }
    // The hints sit above the footer: the paths are what the work touches, and the footer is
    // whose it is and when. A note reads top-down — what it is, what it says, where it is, what
    // it still owes, whose it is — in the order a reader reaches for those facts.
    if (card.paths.length > 0) {
      body.appendChild(paths(card, PATH_CHIPS, peers));
      // Only a truncated list is described: the hints a reader can already see are read in
      // order with the card, and the ones behind the chip have nowhere else to be read.
      if (card.paths.length > PATH_CHIPS) described.push("card-paths-" + card.id);
    }
    // The state row is on every card: what the card owes somebody, the prose it keeps for a reader
    // who cannot see the face, or nothing at all — one line, whose height the face's tokens state.
    // The links are the other half of it: what leaving the card undone holds up.
    var reason = reasonOf(card);
    var holds = card.dependents === undefined ? undefined : "holds up " + card.dependents;
    var why = reason === undefined ? holds : holds === undefined ? reason.text : reason.text + " \u00b7 " + holds;
    var line = el("p", "bf-row__reason", "");
    line.id = "card-reason-" + card.id;
    if (reason !== undefined && reason.kind === "note") {
      // A note is prose: the row stays blank, and the words stay in the document where the hover and
      // the title button's description read them.
      if (why !== undefined) line.appendChild(el("span", "sr-only", why));
    } else if (why !== undefined) {
      // The tone is a lookup, not a suffix: a name assembled from a prefix is a name no test can
      // compare with the stylesheet. A card that only holds others up wears the tone a waiting card
      // wears, because it is the same edge read the other way.
      line.setAttribute("data-tone", reasonTone(reason === undefined ? "waiting" : reason.kind));
      // The sentence is a node, not a string: one that carries an age is stamped so the ticker
      // moves it with the lane age beside it.
      var sentenceNode = reasonNode(reason);
      if (sentenceNode !== undefined) line.appendChild(sentenceNode);
      if (holds !== undefined) line.appendChild(document.createTextNode(sentenceNode === undefined ? holds : " \u00b7 " + holds));
    }
    if (why !== undefined) {
      line.title = why;
      described.push(line.id);
    }
    body.appendChild(line);
    body.appendChild(meta);

    // The reason and the hints are drawn below the title, and a keyboard reader never
    // hovers: describing the button with them is what makes a clamped line readable from
    // j/k and from a screen reader alike.
    if (described.length > 0) title.setAttribute("aria-describedby", described.join(" "));

    return item;
  }

  board.cardNode = cardNode;

  /**
   * Whether each drawn card's holder is inside a turn, painted on the node the frame kept.
   *
   * Its own pass rather than a term in the face's key: a turn starting is not the record moving, and
   * replacing the node for it would take the reader's hover and focus off the card they are on — the loss
   * the face key exists to prevent. The frame is the answer, so a lane repainted whole gets the same
   * attribute from this walk, and a card nobody holds is never asked.
   */
  board.paintSpin = function (view) {
    var nodes = document.querySelectorAll(".board-row");
    for (var i = 0; i < nodes.length; i++) {
      var card = board.findCard(view, nodes[i].getAttribute("data-card"));
      var working = card !== undefined && card.working === true;
      // Two claims, one fact: the attribute is what the row's description and this page's other rules
      // read, the class is what the kit's ring is drawn by (#1738).
      marked(nodes[i], "data-working", working);
      var spin = nodes[i].querySelector(".bf-spin");
      if (spin) spin.classList.toggle("bf-spin--on", working);
    }
  };

  /**
   * Draw one lane's cards: the faces' own key decides, and a column whose keys did not move is not
   * touched at all.
   *
   * The signature is the same expression each face carries, so the guard and the nodes cannot
   * disagree about what moved; it is kept on the list rather than the lane, because a column of
   * faces is this module's business and the lane's head is the renderer's. A filter or a fold
   * changes the shown set, so it moves the signature too.
   */
  board.drawFaces = function (list, cards) {
    // One walk for the whole column: the collision map is a fact about the frame, and asking it per
    // card would be the quadratic pair rule run once per face.
    var byHint = board.hintPeers(board.view);
    var keys = [];
    for (var i = 0; i < cards.length; i++) keys.push(faceSig(board.view, cards[i], byHint[cards[i].id]));
    var sig = keys.join(",");
    if (list.getAttribute("data-sig") === sig) return;
    list.setAttribute("data-sig", sig);
    board.drawKeyed(
      list,
      cards,
      function (card) {
        return cardNode(card, byHint[card.id]);
      },
      { refocus: focusFace, focusKey: "data-card" }
    );
  };

  /** Put the keyboard back where a replaced face left it: the title is the card's one control. */
  function focusFace(node) {
    var title = node.querySelector(".bf-row__title");
    if (title) title.focus();
  }
  board.stamp = stamp;
  board.sentence = sentence;
  board.speak = speak;
  board.speakAll = speakAll;
  // The one builder a surface uses when a fact carries an age: the dialog's rows read it too, so
  // a record's clock is the ticker's business and not a second one of its own.
  board.priorityClass = PRIORITY_CLASS;

  /** Set a mark on a card, or drop it, so one that lost it does not keep it. */
  function marked(node, name, on) {
    if (on) node.setAttribute(name, "true");
    else node.removeAttribute(name);
  }

  /**
   * Give a clamped title the hover the rest of the face has.
   *
   * The title is the one field with nowhere else to be read: the reason, the hints and the
   * plus-N chip each carry their whole sentence on a hover and describe the title button with
   * it, and a two-line clamp with no title left a long name readable only by opening the
   * card. A card in a folded lane or on the other tab measures as nothing, so it keeps
   * what it had and the next pass tries again once a reader can see it.
   */
  function fitTitle(card) {
    var node = card.querySelector(".bf-row__title");
    if (!node || !node.getClientRects || node.getClientRects().length === 0) return;
    if (node.scrollHeight > node.clientHeight + 1) node.title = node.textContent;
    else node.removeAttribute("title");
  }

  /**
   * Paint the card the reader is on, the cards they have already read, the cards a peer just
   * moved, and the hover a clamped title needs.
   *
   * j/k walks the drawn cards and wraps, so walking a lane and coming back looked
   * exactly like arriving for the first time. The two ids are the client's own — never
   * sent anywhere — and this runs after every frame as well as on a focus and an open,
   * because a lane is rebuilt whole when its cards move. The change mark is the one of the
   * three the client does not keep: it is the frame's answer, cleared on its own timer.
   */
  board.markCards = function () {
    var nodes = document.querySelectorAll(".board-row");
    for (var i = 0; i < nodes.length; i++) {
      var id = nodes[i].getAttribute("data-card");
      marked(nodes[i], "data-current", board.current !== undefined && String(board.current) === id);
      marked(nodes[i], "data-visited", board.visited !== undefined && board.visited[id] === true);
      marked(nodes[i], "data-changed", board.changed !== undefined && board.changed[id] === true);
      fitTitle(nodes[i]);
    }
  };
})();`;
