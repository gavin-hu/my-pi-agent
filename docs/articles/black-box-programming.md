# Black-box programming

*A builder's log of the five things I read instead of a diff — and what each one cost me to learn.*

<img src="../../assets/cards/black-box-hero.png" alt="A poster headed Five things, none of them code: on the left a box labelled the model, the diff and the internals, and the line the part nobody reads at the sign; on the right five arrows pointing back out to a column headed what I actually read — contract, run line, note, tree and boundary, each with the words that say what it settles" width="1200" height="628">

The question I get every time someone opens this repo: "who reviewed all this code?"

I did not. That is the point of this post.

`@gavin-hu/my-pi-agent` is a Pi package — 22 extensions, 6 skills, 2 themes — with more than a thousand finished cards in its board's archive. One gate guards it: `bun run check`. Two signatures gate every card: the *contract* is approved before any work starts, and the *run* is signed before it lands. The pen belongs to the seat, never to the session doing the work — and the seat is mine. I sign both.

What I do not do is read the diff.

What I read instead is five things, and none of them is code: a contract, a run line, a note, a tree, a boundary. Below is the builder's log of discovering them — in the order I lost each habit, each with the failure that cost me the habit.

Two boundaries before you are disappointed. I don't read the diff at the sign; I do read the merge conflict, by hand, every time `main` comes back into a branch. And of the five failures below, not one was a bug in the code — all five were failures of the *oracle*.

## 1. I stopped reading the diff. I read the contract's four lines.

A card cannot leave `plan` until it promises four things: **goal**, **acceptance**, **scopeOut**, **verify**. Verify is not a description. It is a command whose failure is this card's own half-done case — for a broad card, `bun run check`; for a narrow one, the suite that would have caught it.

<img src="../../assets/screens/card-dialog.png" alt="The card dialog over the board: the card's title with its kind, owner, lane and age; the state line saying who finished it; the contract with goal, acceptance, scope out and verify named on the left and the words that answer each on the right; the approval line naming the pen and how long ago; then the plan it starts from, the paths that bound it, and the record's last write, review and landing" width="1280" height="799">

Four, not one, because each line refuses a different lie. *Goal* refuses work nobody wanted. *Acceptance* refuses work that only handles the author's case. *ScopeOut* refuses work that quietly grew. *Verify* refuses work that isn't done — and it is the only one a machine can argue with.

Read those four lines instead of a 400-line diff and you are reading the same decision in a form you can check in ninety seconds.

**The failure.** The work was done and the gate was green, so I presented it. The gate refused — and it was right. What I had tested was a *working tree*. What I presented was a *commit*. One line in a test fixture had been written and never staged. My checkout passed; the commit did not; the sha I was vouching for did not contain the fix I had been happily running for an hour.

The repair is one line, and its commit message is better than any explanation I could write: *"the tip failed the suite its working tree had passed — the present named a commit whose checked-out tree was tested and whose commit was not."*

You stop reading the diff, and the diff becomes the thing you must be most careful about. Not its content. Its identity.

<!-- Image 2: no brief left — the card dialog above is the picture it asked for. -->

## 2. I stopped reading the internals. I read one line of a plan.

Every plan here carries a section called Verification — the sixth of eight, between the risks and the steps — and every item in it is one of two shapes: `— run: <command>` or `— judged`. That is the entire design. A claim is either proven by a machine or admitted to be a human's opinion, and there is no third shape for "probably fine".

It is the smallest gate I own. It fits in a diff of a plan. It survives `/compact`. When a 60-line plan arrives for approval and something in me wants to skim, I read that section and the Outcome line, and nothing else.

**The failure is the quiet one.** `— judged` is a word that gets copy-pasted. On its own item it is honest — "this looks right at 40 columns in the settings pane" is a real judgement nobody can script. It goes dishonest by *drift*: a change nobody looked at inherits a `judged` from the item above it, because the shape of the section looked right.

Nobody diffs a plan. That is exactly why the word has to be checked — and the tool will not check it for me: a claim that names no command is read as `judged` at the close, because the close asks a person either way. So the rule is mine rather than the tool's: an item is `judged` only when I can name who judged it, and everything else names a command.

## 3. I stopped trusting my memory. I read a note.

The session ends. The context is compacted. `/resume` rebuilds the branch and not my head. So every rule this repository taught me the hard way goes into one plain markdown file — a few hundred characters, dated to the minute, written by hand, editable by hand, and injected before the next turn.

Not documentation. Documentation is for other people. These are the things that were true in the moment I learned them and would have been expensive to relearn: which module count is a ceiling, which directory a module belongs to, which command must be re-run after a landing.

**The failure.** I landed a card that merged a rule source, then asked the board to archive a finished card. It refused — every board write was refused — naming the files that had changed and telling me to restart Pi, because a running process keeps the library modules it imported however many cards it reads.

An hour, once. Then a three-line note, which has now been read before every turn for weeks and costs nothing. The failure isn't interesting. The *conversion rate* is: one note per surprise, forever, is the cheapest engineering I do.

## 4. I stopped trusting "tests pass". I read the tree the signature covers.

This is the one I most want you to remember, because it was not a code bug and it broke everything the other sections rest on.

I ran the suite like this: `bun test extensions/… | tail -40`. A suite failed. The screen showed the tail of a red run and the pipeline exited **0**, because a pipeline in a shell returns the exit code of its last command — and the last command was `tail`.

So a red gate read green, an over-budget ratchet row (the module-count ceiling) sat behind it, and I presented the card on top of a lie I had constructed myself.

<img src="../../assets/cards/black-box-tail.png" alt="A terminal band: bun test extensions/… | tail -40 shows the tail of a red run, 1 fail, and then echo $? answers 0 — the pipeline returns its last command's status, the tail's, not the suite's" width="1200" height="400">

*"The code-review block draws the review, not the model's sentence."* The fix worth having was not in my discipline. It was in the gate:

- `present` runs the contract's verify command itself, in the tree the card names, and refuses when the command fails, when the tree is dirty, or when the module or suite size bars are red.
- `sign` runs nothing. It signs the run that was presented.
- A signature records the commit's **tree** as well as its sha, so a landing that moves the tip past the spot-check is refused instead of merged.
- The landing refuses a merge subject the card has outgrown, and a branch whose tip moved after the sign.

I did not invent that last one from paranoia. I signed a card, merged `main` in to land it, and the signature no longer covered what would merge.

One honest asymmetry remains, and it's the most useful thing in this post: **two gates refuse, one habit only hopes.** `present` and the landing refuse. But `bun run check` itself is a habit — a landing runs neither the gate nor the formatter. If I skip it, nothing stops me. The machine gates are real gates. The rest is character.

## 5. I stopped trusting my checkout. I read the boundary.

A task moves onto its own branch in a `git worktree` before I touch it, and while a card is in `execute` its `paths` bound what may be written. The shell is closed entirely while a card sits in `plan`.

**The failure is my favourite, because it is arithmetic.** There is a bar: no module past an agreed number of lines, measured on the tip you present. I trimmed a module to exactly the bar — proud of myself, standing on the line — and merged into a `main` that had added a line to the same file. A clean merge keeps both sides, because that is what a clean merge does. It was one line over.

A landing runs neither the gate nor the formatter, so nothing caught it in the merge itself.

The rule since then: never land anything *exactly* on a bar. A bar is a ceiling, not a shelf, and two people respecting a ceiling exactly is how you cross it.

The same class of thing bit the boundary. The write boundary is *literal*: while editing inside a worktree, the worktree's own path has to be in the card's paths, and out again before presenting. It is a fact about where the bytes are, not about what I meant. Gates that check intent are called reviewers. Gates that check paths are called tests, and they are the only ones I can have at this speed.

## 6. What it costs

The bill, since the argument is only as good as the bill:

**Black-box programming doesn't remove checking. It relocates it** — from the diff to the gate — and then the gate gets all the scrutiny the diff used to get. Most of my work now is gate work: making a refusal legible, making a bar measurable, making a signature cover the thing that actually merges.

**A gate you don't trust is worse than no gate**, because it converts attention into confidence. The `tail` bug didn't cost me a test run. It cost me a signature, and a card's worth of faith in my own green screens.

**It does not transfer to everything.** A repo with no failing command, a solo script, a UI you have to see, a migration you cannot run twice — there the box stays shut and you read the code. The rule of thumb is narrow and honest: black-box works where a command can fail you, and almost nowhere else.

**And the bound matters.** I don't read the diff at the sign. I read the conflict, the plan's run lines, the contract's four lines, the note, and the tree. That is a smaller job than reviewing code — and it is the only reason this repository has 22 extensions instead of 3.

## Close

A thousand cards. No diff review. Five things I read instead.

If you want the mechanism rather than the story, [`card`](../extensions/card.md) is the whole practice in one page: the four contract lines, the two signatures, and what a refusal says.

[github.com/gavin-hu/my-pi-agent](https://github.com/gavin-hu/my-pi-agent)
